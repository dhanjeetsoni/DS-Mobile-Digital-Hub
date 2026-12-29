use serde::{Serialize,Deserialize};
#[derive(Clone,Serialize,Deserialize,Debug)]
#[serde(rename_all="camelCase")]
pub struct PrinterDevice{
 pub id:String,pub name:String,pub kind:String,pub status:String,pub detail:String,
 pub is_default:bool,pub direct:bool,
}
#[cfg(target_os="windows")]
pub mod windows {
 use super::PrinterDevice;
 use serde::{Deserialize,Serialize};
 use std::{fs, path::{Path,PathBuf},process::Command,os::windows::process::CommandExt};
 use tauri::Manager;
 const SCRIPT:&str=include_str!("windows-print.ps1");
 #[derive(Serialize,Deserialize,Clone)]
 #[serde(rename_all="camelCase")]
 pub struct Manifest {pub printer:String,pub name:String,pub width:f64,pub height:f64,pub color:bool,pub duplex:bool,pub pages:usize,pub dpi:u32}
 fn script(mode:&str,manifest:Option<&Path>,job:Option<&str>)->Result<String,String>{
  use base64::{engine::general_purpose::STANDARD,Engine};
  let encoded=STANDARD.encode(SCRIPT.encode_utf16().flat_map(u16::to_le_bytes).collect::<Vec<_>>());
  let root=std::env::var_os("SystemRoot").ok_or("Windows system directory is missing")?;
  let exe=PathBuf::from(root).join("System32/WindowsPowerShell/v1.0/powershell.exe");
  let mut cmd=Command::new(exe);cmd.args(["-NoLogo","-NoProfile","-NonInteractive","-EncodedCommand",&encoded]).creation_flags(0x08000000).env("JACC_PRINT_MODE",mode).env_remove("JACC_TEST_OUTPUT");
  if let Some(p)=manifest{cmd.env("JACC_PRINT_MANIFEST",p);}if let Some(j)=job{cmd.env("JACC_PRINT_JOB",j);}
  let result=cmd.output().map_err(|_|"Windows print service could not start")?;
  if !result.status.success(){let msg=String::from_utf8_lossy(&result.stderr);return Err(if msg.trim().is_empty(){"Windows printer did not accept the operation.".into()}else{msg.trim().chars().take(350).collect()})}
  Ok(String::from_utf8_lossy(&result.stdout).trim().trim_start_matches('\u{feff}').to_string())
 }
 pub fn list()->Result<Vec<PrinterDevice>,String>{let raw=script("list",None,None)?;serde_json::from_str(&raw).map_err(|_|"Windows returned an invalid printer list".into())}
 fn root(app:&tauri::AppHandle)->Result<PathBuf,String>{Ok(app.path().app_cache_dir().map_err(|e|e.to_string())?.join("direct-print"))}
 fn dir(app:&tauri::AppHandle,id:&str)->Result<PathBuf,String>{let uuid=uuid::Uuid::parse_str(id).map_err(|_|"Invalid print session")?;Ok(root(app)?.join(uuid.to_string()))}
 pub fn begin(app:&tauri::AppHandle,manifest:Manifest)->Result<String,String>{
  if manifest.pages==0||manifest.pages>200||!(30.0..=600.0).contains(&manifest.width)||!(30.0..=600.0).contains(&manifest.height)||!(150..=450).contains(&manifest.dpi)||manifest.printer.len()>500||manifest.printer.is_empty(){return Err("Invalid print settings.".into())}
  // Reconfirm availability before transmitting any customer pages.
  let printer=list()?.into_iter().find(|p|p.id==format!("win:{}",manifest.printer)).ok_or("Selected printer is no longer installed.")?;
  if !printer.direct||matches!(printer.status.as_str(),"offline"|"attention"|"unavailable"){return Err(format!("{}: {}",printer.name,printer.detail))}
  let id=uuid::Uuid::new_v4().to_string();let path=dir(app,&id)?;fs::create_dir_all(&path).map_err(|e|e.to_string())?;
  if let Err(e)=fs::write(path.join("manifest.json"),serde_json::to_vec(&manifest).map_err(|_|"Invalid print settings")?){let _=fs::remove_dir_all(&path);return Err(e.to_string())}Ok(id)
 }
 fn read_manifest(path:&Path)->Result<Manifest,String>{serde_json::from_slice(&fs::read(path.join("manifest.json")).map_err(|_|"Print session expired")?).map_err(|_|"Invalid print session".into())}
 pub fn page(app:&tauri::AppHandle,id:&str,index:usize,bytes:Vec<u8>)->Result<(),String>{
  let path=dir(app,id)?;let manifest=read_manifest(&path)?;
  if index>=manifest.pages||!bytes.starts_with(&[0xff,0xd8,0xff])||bytes.len()>20*1024*1024{return Err("Invalid print page".into())}
  let target=path.join(format!("page-{index:04}.jpg"));let total: u64=fs::read_dir(&path).map_err(|_|"Print session expired")?.filter_map(Result::ok).filter(|e|e.path().extension().and_then(|s|s.to_str())==Some("jpg")).filter_map(|e|e.metadata().ok()).map(|m|m.len()).sum();
  if target.exists()||total+bytes.len() as u64>250*1024*1024{return Err("Print job is too large or repeated. Split it into smaller jobs.".into())}
  fs::write(target,bytes).map_err(|e|e.to_string())
 }
 pub fn submit(app:&tauri::AppHandle,id:&str)->Result<String,String>{
  let path=dir(app,id)?;let result=(||{let m=read_manifest(&path)?;if (0..m.pages).any(|i|!path.join(format!("page-{i:04}.jpg")).is_file()){return Err("Some printable pages are missing".into())}script("print",Some(&path.join("manifest.json")),Some(id))?;Ok(format!("win:{id}"))})();let _=fs::remove_dir_all(path);result
 }
 pub fn abort(app:&tauri::AppHandle,id:&str){if let Ok(p)=dir(app,id){let _=fs::remove_dir_all(p);}}
 pub fn status(id:&str)->Result<String,String>{uuid::Uuid::parse_str(id).map_err(|_|"Invalid print job")?;script("status",None,Some(id))}
 pub fn cleanup(app:&tauri::AppHandle){if let Ok(p)=root(app){let _=fs::remove_dir_all(p);}}
}
pub mod ipp {
 use super::PrinterDevice;
 use std::{net::Ipv4Addr,collections::HashMap,time::Duration};
 use reqwest::{Url,Client};
 type Attrs=HashMap<String,Vec<Vec<u8>>>;
 fn endpoint(uri:&str)->Result<(String,Url),String>{
  if uri.len()>400{return Err("Printer address is too long.".into())}
  let raw=if uri.starts_with("ipp://")||uri.starts_with("ipps://"){uri.to_string()}else{format!("ipp://{uri}:631/ipp/print")};
  let parsed=Url::parse(&raw).map_err(|_|"Enter a local printer IP or complete ipp:// address.")?;
  if !matches!(parsed.scheme(),"ipp"|"ipps")||!parsed.username().is_empty()||parsed.password().is_some()||parsed.query().is_some()||parsed.fragment().is_some(){return Err("Enter a local IPP printer URI without login details.".into())}
  let ip:Ipv4Addr=parsed.host_str().ok_or("Missing printer address")?.parse().map_err(|_|"Use the printer's local IPv4 address, for example 192.168.1.50.")?;
  if !ip.is_private()&&!ip.is_link_local(){return Err("Only local network printer addresses are supported.".into())}
  let port=parsed.port().unwrap_or(631);if port==0{return Err("Invalid printer port".into())}
  let path=if parsed.path().is_empty()||parsed.path()=="/"{"/ipp/print"}else{parsed.path()};
  let normalized=format!("{}://{ip}:{port}{path}",parsed.scheme());
  let transport=Url::parse(&format!("{}://{ip}:{port}{path}",if parsed.scheme()=="ipps"{"https"}else{"http"})).map_err(|_|"Invalid printer address")?;
  Ok((normalized,transport))
 }
 fn attr(out:&mut Vec<u8>,tag:u8,name:&str,value:&[u8]){
  out.push(tag);out.extend_from_slice(&(name.len() as u16).to_be_bytes());out.extend_from_slice(name.as_bytes());out.extend_from_slice(&(value.len() as u16).to_be_bytes());out.extend_from_slice(value);
 }
 fn request(op:u16,uri:&str)->Vec<u8>{let mut b=vec![2,0];b.extend(op.to_be_bytes());b.extend(1u32.to_be_bytes());b.push(1);attr(&mut b,0x47,"attributes-charset",b"utf-8");attr(&mut b,0x48,"attributes-natural-language",b"en");attr(&mut b,0x45,"printer-uri",uri.as_bytes());b}
 fn read_len(bytes:&[u8],i:&mut usize)->Result<usize,String>{let v=bytes.get(*i..*i+2).ok_or("Truncated IPP response")?;*i+=2;Ok(u16::from_be_bytes([v[0],v[1]]) as usize)}
 fn parse(bytes:&[u8])->Result<Attrs,String>{
  if bytes.len()<9||!matches!(bytes[0],1|2)||bytes[4..8]!=1u32.to_be_bytes(){return Err("Invalid IPP response".into())}
  let code=u16::from_be_bytes([bytes[2],bytes[3]]);if code>=0x0100{return Err(format!("Printer rejected the IPP request (0x{code:04x})."))}
  let mut i=8;let mut name=String::new();let mut attrs=Attrs::new();
  while let Some(&tag)=bytes.get(i){i+=1;if tag==3{return Ok(attrs)}if tag<=0x0f{name.clear();continue}
   let nl=read_len(bytes,&mut i)?;let n=bytes.get(i..i+nl).ok_or("Truncated IPP attribute")?;i+=nl;if nl>0{name=String::from_utf8_lossy(n).into_owned();}
   let vl=read_len(bytes,&mut i)?;let v=bytes.get(i..i+vl).ok_or("Truncated IPP value")?;i+=vl;if !name.is_empty(){attrs.entry(name.clone()).or_default().push(v.to_vec());}
  }Err("IPP response has no end marker".into())
 }
 fn number(a:&Attrs,k:&str)->Option<i32>{let v=a.get(k)?.first()?;Some(i32::from_be_bytes(v.as_slice().try_into().ok()?))}
 fn strings(a:&Attrs,k:&str)->Vec<String>{a.get(k).map(|v|v.iter().map(|s|String::from_utf8_lossy(s).to_string()).collect()).unwrap_or_default()}
 fn first(a:&Attrs,k:&str)->String{strings(a,k).first().cloned().unwrap_or_default()}
 async fn send(url:Url,body:Vec<u8>,timeout:u64)->Result<Attrs,String>{
  let client=Client::builder().no_proxy().redirect(reqwest::redirect::Policy::none()).connect_timeout(Duration::from_secs(4)).timeout(Duration::from_secs(timeout)).build().map_err(|_|"Network printing unavailable")?;
  let mut r=client.post(url).header("Content-Type","application/ipp").body(body).send().await.map_err(|_|"Printer did not reply. Check its power, Wi-Fi, IPP address and job queue before retrying.")?;
  if !r.status().is_success(){return Err(format!("Printer replied HTTP {}. Check its IPP endpoint.",r.status().as_u16()))}
  let mut bytes=Vec::new();while let Some(c)=r.chunk().await.map_err(|_|"Printer response incomplete. Check its queue before retrying.")?{if bytes.len()+c.len()>1024*1024{return Err("Printer response too large.".into())}bytes.extend_from_slice(&c);}
  parse(&bytes)
 }
 async fn attributes(uri:&str)->Result<(String,Url,Attrs),String>{
  let (uri,url)=endpoint(uri)?;let mut b=request(0x000b,&uri);
  for (i,k) in ["printer-name","printer-state","printer-state-reasons","printer-is-accepting-jobs","document-format-supported","media-supported","sides-supported","print-color-mode-supported","print-scaling-supported"].iter().enumerate(){attr(&mut b,0x44,if i==0{"requested-attributes"}else{""},k.as_bytes());}b.push(3);
  let a=send(url.clone(),b,8).await?;Ok((uri,url,a))
 }
 fn ready(a:&Attrs)->bool{matches!(number(a,"printer-state"),Some(3|4))&&a.get("printer-is-accepting-jobs").and_then(|v|v.first()).map(|v|v.as_slice()==[1]).unwrap_or(false)}
 pub async fn check(uri:&str)->Result<PrinterDevice,String>{
  let (uri,_,a)=attributes(uri).await?;let direct=strings(&a,"document-format-supported").iter().any(|v|v=="application/pdf");let name=first(&a,"printer-name");let reasons=strings(&a,"printer-state-reasons").join(", ");
  Ok(PrinterDevice{id:format!("ipp:{uri}"),name:if name.is_empty(){uri.clone()}else{name},kind:"ipp".into(),status:if ready(&a){if number(&a,"printer-state")==Some(4){"printing".into()}else{"ready".into()}}else{"attention".into()},detail:format!("{} · {}{}",uri,if direct{"PDF direct supported"}else{"Use system print; PDF direct unavailable"},if reasons.is_empty(){String::new()}else{format!(" · {reasons}")}),is_default:false,direct})
 }
 fn media(w:f64,h:f64,supported:&[String])->Option<String>{
  let (w,h)=(w.min(h),w.max(h));
  let known=[(210.,297.,"iso_a4_210x297mm"),(148.,210.,"iso_a5_148x210mm"),(297.,420.,"iso_a3_297x420mm"),(215.9,279.4,"na_letter_8.5x11in"),(215.9,355.6,"na_legal_8.5x14in"),(101.6,152.4,"na_index-4x6_4x6in"),(127.,177.8,"na_5x7_5x7in")];
  if let Some((_,_,k))=known.iter().find(|(a,b,_)|(w-*a).abs()<1.0&&(h-*b).abs()<1.0){if let Some(v)=supported.iter().find(|v|v.as_str()==*k){return Some(v.clone())}}
  // PWG media names end in WIDTHxHEIGHT followed by mm or in.
  for k in supported{if let Some((_,suffix))=k.rsplit_once('_'){let (v,mul)=if let Some(s)=suffix.strip_suffix("mm"){(s,1.)}else if let Some(s)=suffix.strip_suffix("in"){(s,25.4)}else{continue};if let Some((aa,bb))=v.split_once('x'){if let (Ok(a),Ok(b))=(aa.parse::<f64>(),bb.parse::<f64>()){if (a.min(b)*mul-w).abs()<1.0&&(a.max(b)*mul-h).abs()<1.0{return Some(k.clone())}}}}}
  None
 }
 pub async fn print(uri:&str,pdf:Vec<u8>,name:&str,w:f64,h:f64,color:bool,duplex:bool)->Result<String,String>{
  let (uri,url,a)=attributes(uri).await?;
  if !ready(&a){return Err("Network printer is stopped or not accepting jobs.".into())}
  if !strings(&a,"document-format-supported").iter().any(|v|v=="application/pdf"){return Err("This printer does not support direct PDF. Use the system printer service.".into())}
  let paper=media(w,h,&strings(&a,"media-supported")).ok_or("Printer does not advertise the selected paper size. Use system printing to choose compatible paper.")?;
  let sides=if duplex{"two-sided-long-edge"}else{"one-sided"};if !strings(&a,"sides-supported").iter().any(|v|v==sides){return Err("Printer does not advertise the selected single/double-sided setting. Use system printing.".into())}
  if !strings(&a,"print-scaling-supported").iter().any(|v|v=="none"){return Err("Printer cannot confirm actual-size direct printing. Use system printing at 100%.".into())}
  let mut b=request(0x0002,&uri);attr(&mut b,0x42,"requesting-user-name",b"CyberCafe");attr(&mut b,0x42,"job-name",name.as_bytes());attr(&mut b,0x49,"document-format",b"application/pdf");attr(&mut b,0x22,"ipp-attribute-fidelity",&[1]);b.push(2);attr(&mut b,0x21,"copies",&1u32.to_be_bytes());attr(&mut b,0x44,"media",paper.as_bytes());attr(&mut b,0x44,"sides",sides.as_bytes());attr(&mut b,0x44,"print-scaling",b"none");
  let mode=if color{"color"}else{"monochrome"};if strings(&a,"print-color-mode-supported").iter().any(|v|v==mode){attr(&mut b,0x44,"print-color-mode",mode.as_bytes());}else if color&&!strings(&a,"print-color-mode-supported").iter().any(|v|v=="auto"){return Err("Printer does not advertise colour printing.".into())}
  b.push(3);b.extend(pdf);let a=send(url,b,120).await?;let id=number(&a,"job-id").ok_or("Printer accepted the request but did not return a job ID. Check its queue before retrying.")?;
  use base64::{Engine,engine::general_purpose::URL_SAFE_NO_PAD};Ok(format!("ippjob:{}:{id}",URL_SAFE_NO_PAD.encode(uri)))
 }
 pub async fn status(key:&str)->Result<String,String>{
  use base64::{Engine,engine::general_purpose::URL_SAFE_NO_PAD};let (u,id)=key.rsplit_once(':').ok_or("Invalid network print job")?;let raw=String::from_utf8(URL_SAFE_NO_PAD.decode(u).map_err(|_|"Invalid print job")?).map_err(|_|"Invalid print job")?;let id:i32=id.parse().map_err(|_|"Invalid print job")?;let (uri,url)=endpoint(&raw)?;let mut b=request(0x0009,&uri);attr(&mut b,0x21,"job-id",&id.to_be_bytes());attr(&mut b,0x42,"requesting-user-name",b"CyberCafe");attr(&mut b,0x44,"requested-attributes",b"job-state");b.push(3);let a=send(url,b,8).await?;
  Ok(match number(&a,"job-state"){Some(7)=>"cancelled",Some(8)=>"failed",Some(9)=>"completed",_=>"submitted"}.into())
 }
 #[cfg(test)]mod tests{use super::*;#[test]fn local_and_media(){assert!(endpoint("192.168.0.12").is_ok());assert!(endpoint("ipp://8.8.8.8/ipp").is_err());assert!(endpoint("ipp://user@192.168.0.12/ipp").is_err());assert_eq!(media(297.,210.,&["iso_a4_210x297mm".into()]).unwrap(),"iso_a4_210x297mm");assert!(media(55.,76.,&["iso_a4_210x297mm".into()]).is_none())}
 #[test]fn parses_repeated_values(){let mut b=vec![2,0,0,0,0,0,0,1,4];attr(&mut b,0x44,"media-supported",b"a");attr(&mut b,0x44,"",b"b");b.push(3);assert_eq!(strings(&parse(&b).unwrap(),"media-supported"),vec!["a","b"]);assert!(parse(&b[..b.len()-2]).is_err())}}
}
