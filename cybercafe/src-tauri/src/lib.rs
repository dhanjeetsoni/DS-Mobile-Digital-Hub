use base64::{engine::general_purpose::STANDARD, Engine};
use serde::{Deserialize,Serialize};
use std::{sync::{Arc,Mutex},time::{Duration,Instant},io::Read};
use tauri::Manager;
mod printers;
use printers::PrinterDevice;
const MAX:usize=40*1024*1024;
fn decode(data:&str)->Result<Vec<u8>,String>{if data.len()>MAX*4/3+8{return Err("File is too large".into())}let b=STANDARD.decode(data).map_err(|_|"Invalid file")?;if b.is_empty()||b.len()>MAX{return Err("Invalid file size".into())}Ok(b)}
fn safe_name(name:&str)->String{let n:String=name.chars().filter(|c|c.is_ascii_alphanumeric()||".-_".contains(*c)).take(90).collect();if n.is_empty()||n=="."||n==".."{"document.pdf".into()}else{n}}
#[cfg(target_os="android")]
struct Native(tauri::plugin::PluginHandle<tauri::Wry>);
#[tauri::command]
async fn save_file(app:tauri::AppHandle,name:String,data:String,mime:String)->Result<bool,String>{
 let bytes=decode(&data)?;let name=safe_name(&name);
 #[cfg(target_os="android")] {let _=bytes; return app.state::<Native>().0.run_mobile_plugin_async("saveFile",serde_json::json!({"name":name,"data":data,"mime":mime})).await.map_err(|e|e.to_string());}
 #[cfg(target_os="windows")] {let _=(app,mime);if let Some(f)=rfd::AsyncFileDialog::new().set_file_name(&name).save_file().await{std::fs::write(f.path(),bytes).map_err(|e|e.to_string())?;return Ok(true)}return Ok(false)}
 #[allow(unreachable_code)] Err("Use browser export on this system".into())
}
#[tauri::command]
async fn print_pdf(app:tauri::AppHandle,data:String,name:String,width:f64,height:f64,color:bool,duplex:bool)->Result<String,String>{
 let bytes=decode(&data)?;if !bytes.starts_with(b"%PDF-"){return Err("Invalid PDF".into())}
 if !(30.0..=600.0).contains(&width)||!(30.0..=600.0).contains(&height){return Err("Invalid paper size".into())}
 #[cfg(target_os="android")] {let _=bytes;return app.state::<Native>().0.run_mobile_plugin_async("printPdf",serde_json::json!({"name":safe_name(&name),"data":data,"width":width,"height":height,"color":color,"duplex":duplex})).await.map_err(|e|e.to_string());}
 #[cfg(target_os="windows")] {return Err("Select a Windows printer before printing.".into());}
 #[allow(unreachable_code)] Err("Print is supported in the native app".into())
}
#[tauri::command]
async fn printer_devices(app:tauri::AppHandle)->Result<Vec<PrinterDevice>,String>{
 #[cfg(target_os="windows")] {return tauri::async_runtime::spawn_blocking(printers::windows::list).await.map_err(|e|e.to_string())?;}
 #[cfg(target_os="android")] {return app.state::<Native>().0.run_mobile_plugin_async("printerDevices",serde_json::json!({})).await.map_err(|e|e.to_string());}
 #[allow(unreachable_code)] Ok(vec![])
}
#[tauri::command]
async fn print_system_settings(app:tauri::AppHandle)->Result<bool,String>{
 #[cfg(target_os="android")] {return app.state::<Native>().0.run_mobile_plugin_async("printSettings",serde_json::json!({})).await.map_err(|e|e.to_string());}
 #[allow(unreachable_code)] Err("Open Settings > Printers & scanners in Windows.".into())
}
#[tauri::command]
async fn check_network_printer(uri:String)->Result<PrinterDevice,String>{printers::ipp::check(&uri).await}
#[tauri::command]
async fn print_network_pdf(uri:String,data:String,name:String,width:f64,height:f64,color:bool,duplex:bool)->Result<String,String>{
 let pdf=decode(&data)?;if !pdf.starts_with(b"%PDF-")||!(30.0..=600.0).contains(&width)||!(30.0..=600.0).contains(&height){return Err("Invalid PDF or paper size".into())}
 printers::ipp::print(&uri,pdf,&safe_name(&name),width,height,color,duplex).await
}
#[tauri::command]
async fn print_begin(app:tauri::AppHandle,printer:String,name:String,width:f64,height:f64,color:bool,duplex:bool,pages:usize,dpi:u32)->Result<String,String>{
 #[cfg(target_os="windows")] {return tauri::async_runtime::spawn_blocking(move||printers::windows::begin(&app,printers::windows::Manifest{printer,name:safe_name(&name),width,height,color,duplex,pages,dpi})).await.map_err(|e|e.to_string())?;}
 #[allow(unreachable_code)] Err("Windows only".into())
}
#[tauri::command]
async fn print_page(app:tauri::AppHandle,id:String,index:usize,data:String)->Result<(),String>{
 #[cfg(target_os="windows")] {let bytes=decode(&data)?;return tauri::async_runtime::spawn_blocking(move||printers::windows::page(&app,&id,index,bytes)).await.map_err(|e|e.to_string())?;}
 #[allow(unreachable_code)] Err("Windows only".into())
}
#[tauri::command]
async fn print_submit(app:tauri::AppHandle,id:String)->Result<String,String>{
 #[cfg(target_os="windows")] {return tauri::async_runtime::spawn_blocking(move||printers::windows::submit(&app,&id)).await.map_err(|e|e.to_string())?;}
 #[allow(unreachable_code)] Err("Windows only".into())
}
#[tauri::command]
async fn print_abort(app:tauri::AppHandle,id:String)->Result<(),String>{
 #[cfg(target_os="windows")] {printers::windows::abort(&app,&id);}
 Ok(())
}
#[tauri::command]
async fn print_status(app:tauri::AppHandle,id:String)->Result<String,String>{
 if let Some(key)=id.strip_prefix("ippjob:"){return printers::ipp::status(key).await}
 #[cfg(target_os="windows")] {if let Some(key)=id.strip_prefix("win:"){let key=key.to_owned();return tauri::async_runtime::spawn_blocking(move||printers::windows::status(&key)).await.map_err(|e|e.to_string())?;}}
 #[cfg(target_os="android")] {return app.state::<Native>().0.run_mobile_plugin_async("printStatus",serde_json::json!({"id":id})).await.map_err(|e|e.to_string());}
 #[allow(unreachable_code)] Ok("submitted".into())
}
#[tauri::command]
async fn clear_print(app:tauri::AppHandle,id:String)->Result<(),String>{
 if uuid::Uuid::parse_str(&id).is_ok(){let p=app.path().app_cache_dir().map_err(|e|e.to_string())?.join("print").join(format!("{id}.pdf"));if p.exists(){std::fs::remove_file(p).map_err(|_|"Close the PDF viewer before removing the temporary file.")?;}}Ok(())
}
#[derive(Clone,Serialize)]
struct Upload {name:String,data:String}
struct Transfer{stop:Arc<std::sync::atomic::AtomicBool>,inbox:Arc<Mutex<Option<Upload>>>}
#[derive(Default)]struct Transfers(Mutex<Option<Transfer>>);
#[tauri::command]
fn stop_transfer(state:tauri::State<Transfers>){if let Ok(mut s)=state.0.lock(){if let Some(t)=s.take(){t.stop.store(true,std::sync::atomic::Ordering::Relaxed);}}}
#[tauri::command]
fn start_transfer(state:tauri::State<Transfers>)->Result<String,String>{
 if let Ok(mut s)=state.0.lock(){if let Some(t)=s.take(){t.stop.store(true,std::sync::atomic::Ordering::Relaxed);}}let socket=std::net::UdpSocket::bind("0.0.0.0:0").map_err(|_|"LAN is unavailable")?;socket.connect("192.0.2.1:9").map_err(|_|"Connect both devices to the same trusted Wi-Fi.")?;let ip=socket.local_addr().map_err(|_|"No LAN address")?.ip();if !ip.is_ipv4()||ip.is_loopback(){return Err("Connect to a local IPv4 Wi-Fi network.".into())}
 let server=tiny_http::Server::http((ip,0)).map_err(|_|"Could not open LAN receiver. Check firewall.")?;let port=server.server_addr().to_ip().ok_or("No LAN address")?.port();let token=uuid::Uuid::new_v4().simple().to_string();let url=format!("http://{ip}:{port}/{token}");
 let inbox=Arc::new(Mutex::new(None));let stop=Arc::new(std::sync::atomic::AtomicBool::new(false));let c_inbox=inbox.clone();let c_stop=stop.clone();
 std::thread::spawn(move ||{use tiny_http::{Method,Response,Header};let deadline=Instant::now()+Duration::from_secs(300);while !c_stop.load(std::sync::atomic::Ordering::Relaxed)&&Instant::now()<deadline{
  let Ok(Some(mut req))=server.recv_timeout(Duration::from_millis(350)) else{continue};let route=format!("/{token}");if req.url()!=route{let _=req.respond(Response::empty(404));continue}
  if req.method()==&Method::Get{let html=r#"<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="no-referrer"><title>Jai Ambey file transfer</title><style>body{font:18px system-ui;margin:30px;max-width:500px}button,input{margin:16px 0;max-width:100%}button{padding:14px}</style><h2>Jai Ambey CyberCafe</h2><p>Send one PDF or photo to the counter on the same trusted Wi-Fi. This transfer expires in 5 minutes.</p><input type="file" id="f" accept="image/jpeg,image/png,image/webp,application/pdf"><button id="b">Send file</button><p id="s"></p><script>b.onclick=async()=>{let file=f.files[0];if(!file||file.size>26214400){s.textContent='Choose a file under 25 MB';return}b.disabled=true;try{let r=await fetch(location.pathname,{method:'POST',headers:{'X-File-Name':encodeURIComponent(file.name)},body:file});s.textContent=r.ok?'Sent. Ask the operator to check the file.':'Transfer failed or expired.';}catch{ s.textContent='Connection failed.';}b.disabled=false};</script>"#;let mut r=Response::from_string(html);if let Ok(h)=Header::from_bytes("Content-Type","text/html; charset=utf-8"){r.add_header(h)}if let Ok(h)=Header::from_bytes("Cache-Control","no-store"){r.add_header(h)}let _=req.respond(r);
  }else if req.method()==&Method::Post{if !matches!(req.body_length(),Some(n) if n>0&&n<=25*1024*1024)||c_inbox.lock().map(|x|x.is_some()).unwrap_or(true){let _=req.respond(Response::empty(413));continue}
   let name=req.headers().iter().find(|h|h.field.equiv("X-File-Name")).map(|h|h.value.as_str().to_owned()).unwrap_or("upload".into());let mut b=Vec::new();if req.as_reader().take(25*1024*1024+1).read_to_end(&mut b).is_err()||b.len()>25*1024*1024{let _=req.respond(Response::empty(400));continue}
   let is_pdf=b.starts_with(b"%PDF-");let is_img=b.starts_with(&[0xff,0xd8,0xff])||b.starts_with(b"\x89PNG\r\n\x1a\n")||b.starts_with(b"RIFF")&&b.get(8..12)==Some(b"WEBP");if !is_pdf&&!is_img{let _=req.respond(Response::empty(415));continue}
   if let Ok(mut slot)=c_inbox.lock(){*slot=Some(Upload{name,data:STANDARD.encode(b)});}let _=req.respond(Response::from_string("OK"));break;
  }else{let _=req.respond(Response::empty(405));}
 }});
 *state.0.lock().map_err(|_|"Receiver unavailable")?=Some(Transfer{stop,inbox});Ok(url)
}
#[tauri::command]
fn take_transfer(state:tauri::State<Transfers>)->Option<Upload>{let inbox=state.0.lock().ok()?.as_ref()?.inbox.clone();let result=inbox.lock().ok()?.take();result}
#[derive(Serialize,Deserialize)]struct Telegram{token:String,chat:String}
fn telegram_path(app:&tauri::AppHandle)->Result<std::path::PathBuf,String>{let dir=app.path().app_local_data_dir().map_err(|e|e.to_string())?;std::fs::create_dir_all(&dir).map_err(|e|e.to_string())?;Ok(dir.join("telegram.json"))}
#[tauri::command]
fn configure_telegram(app:tauri::AppHandle,token:String,chat:String)->Result<bool,String>{let p=telegram_path(&app)?;if token.is_empty()&&chat.is_empty(){if p.exists(){std::fs::remove_file(p).map_err(|e|e.to_string())?;}return Ok(false)}
 if token.len()>128||!token.contains(':')||!token.chars().all(|c|c.is_ascii_alphanumeric()||":_-".contains(c))||chat.parse::<i64>().is_err(){return Err("Enter a Telegram bot token and numeric chat ID.".into())}
 std::fs::write(p,serde_json::to_vec(&Telegram{token,chat}).map_err(|_|"Invalid configuration")?).map_err(|_|"Cannot save Telegram configuration")?;Ok(true)}
#[tauri::command]
async fn telegram_send(app:tauri::AppHandle,text:String,data:Option<String>)->Result<(),String>{
 let raw=std::fs::read(telegram_path(&app)?).map_err(|_|"Connect Telegram in owner settings first")?;let cfg:Telegram=serde_json::from_slice(&raw).map_err(|_|"Invalid Telegram configuration")?;
 let client=reqwest::Client::builder().timeout(Duration::from_secs(25)).redirect(reqwest::redirect::Policy::none()).build().map_err(|_|"Network unavailable")?;
 let base=format!("https://api.telegram.org/bot{}",cfg.token);
 let response=if let Some(data)=data{let pdf=decode(&data)?;client.post(format!("{base}/sendDocument")).multipart(reqwest::multipart::Form::new().text("chat_id",cfg.chat).text("caption",text.chars().take(500).collect::<String>()).part("document",reqwest::multipart::Part::bytes(pdf).file_name("CyberCafe-bill.pdf").mime_str("application/pdf").map_err(|_|"Invalid PDF")?)).send().await}else{client.post(format!("{base}/sendMessage")).json(&serde_json::json!({"chat_id":cfg.chat,"text":text.chars().take(3500).collect::<String>()})).send().await};
 let r=response.map_err(|_|"Telegram response unavailable. Delivery may be uncertain; check chat before retry.")?;if !r.status().is_success(){return Err("Telegram rejected the request. Check bot and chat settings.".into())}let body:serde_json::Value=r.json().await.map_err(|_|"Telegram response uncertain")?;if body["ok"]!=true{return Err("Telegram did not confirm delivery.".into())}Ok(())
}
#[cfg_attr(mobile,tauri::mobile_entry_point)]
pub fn run(){
 let builder=tauri::Builder::default().manage(Transfers::default());
 #[cfg(target_os="android")]
 let builder=builder.plugin(tauri::plugin::Builder::<_,()>::new("cyber-native").setup(|app,api|{let handle=api.register_android_plugin("com.jaiambey.cybernative","CyberNativePlugin")?;app.manage(Native(handle));Ok(())}).build());
 builder.invoke_handler(tauri::generate_handler![save_file,print_pdf,printer_devices,print_system_settings,check_network_printer,print_network_pdf,print_begin,print_page,print_submit,print_abort,print_status,clear_print,start_transfer,stop_transfer,take_transfer,configure_telegram,telegram_send]).setup(|app|{
 #[cfg(target_os="windows")] printers::windows::cleanup(app.handle());
 // Remove only stale temporary print files created by this standalone app.
 if let Ok(dir)=app.path().app_cache_dir(){if let Ok(entries)=std::fs::read_dir(dir.join("print")){for f in entries.flatten(){if f.path().extension().and_then(|s|s.to_str())==Some("pdf"){let _=std::fs::remove_file(f.path());}}}}
 Ok(())
 }).run(tauri::generate_context!()).expect("Jai Ambey CyberCafe startup failed");
}
