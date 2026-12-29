package com.jaiambey.cybernative

import android.app.Activity
import android.content.Intent
import android.os.Bundle
import android.os.CancellationSignal
import android.os.ParcelFileDescriptor
import android.os.Parcel
import android.print.PrintAttributes
import android.print.PrintDocumentAdapter
import android.print.PrintDocumentInfo
import android.print.PrintManager
import android.print.PrintJobId
import android.print.PageRange
import android.util.Base64
import androidx.activity.result.ActivityResult
import app.tauri.annotation.ActivityCallback
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.Plugin
import java.io.FileOutputStream

@InvokeArg
class Payload {
    var data: String = ""
    var name: String = "document.pdf"
    var mime: String = "application/pdf"
    var width: Double = 210.0
    var height: Double = 297.0
    var color: Boolean = true
    var duplex: Boolean = false
    var id: String = ""
}

@TauriPlugin
class CyberNativePlugin(private val host: Activity) : Plugin(host) {
    private fun jobKey(id: PrintJobId?): String? {
        if (id == null) return null
        val parcel=Parcel.obtain()
        return try {
            id.writeToParcel(parcel,0)
            Base64.encodeToString(parcel.marshall(),Base64.NO_WRAP)
        } finally { parcel.recycle() }
    }
    @Command
    fun printerDevices(invoke:Invoke) {
        val records=mutableListOf<Map<String,Any>>()
        val manager=host.getSystemService(PrintManager::class.java)
        records.add(mapOf("id" to "system:android", "name" to "Android print service", "kind" to "system",
            "status" to if(manager==null) "unavailable" else "system", "detail" to "Choose an available USB, Wi-Fi or Bluetooth printer in the system print dialog.",
            "isDefault" to true, "direct" to false))
        try {
            val usb=host.getSystemService(android.hardware.usb.UsbManager::class.java)
            for(device in usb?.deviceList?.values.orEmpty()) {
                val printer=device.deviceClass==7 || (0 until device.interfaceCount).any { device.getInterface(it).interfaceClass==7 }
                if(printer) records.add(mapOf("id" to "usb:${device.deviceId}", "name" to (device.productName ?: device.deviceName),
                    "kind" to "usb", "status" to "attached", "detail" to "USB printer detected. Use a compatible Android print service.",
                    "isDefault" to false, "direct" to false))
            }
        } catch(_:Exception) {}
        invoke.resolveObject(records)
    }
    @Command
    fun printSettings(invoke:Invoke) {
        host.runOnUiThread {
            try { host.startActivity(Intent("android.settings.ACTION_PRINT_SETTINGS")); invoke.resolveObject(true) }
            catch(_:Exception) {invoke.reject("Open printing settings on your Android device.")}
        }
    }
    @Command
    fun saveFile(invoke: Invoke) {
        try {
            val p=invoke.parseArgs(Payload::class.java)
            val intent=Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
                addCategory(Intent.CATEGORY_OPENABLE)
                type=p.mime
                putExtra(Intent.EXTRA_TITLE,p.name)
            }
            startActivityForResult(invoke,intent,"savedDocument")
        } catch(e:Exception){ invoke.reject("Cannot open file picker.") }
    }
    @ActivityCallback
    fun savedDocument(invoke: Invoke, result: ActivityResult) {
        if(result.resultCode!=Activity.RESULT_OK){invoke.resolveObject(false);return}
        try {
            val uri=result.data?.data ?: throw IllegalStateException()
            val data=Base64.decode(invoke.parseArgs(Payload::class.java).data,Base64.DEFAULT)
            host.contentResolver.openOutputStream(uri)?.use { it.write(data) } ?: throw IllegalStateException()
            invoke.resolveObject(true)
        }catch(e:Exception){invoke.reject("Could not save the file.")}
    }
    @Command
    fun printPdf(invoke:Invoke) {
        host.runOnUiThread {
            try {
                val p=invoke.parseArgs(Payload::class.java)
                val bytes=Base64.decode(p.data,Base64.DEFAULT)
                val manager=host.getSystemService(PrintManager::class.java)
                val media=PrintAttributes.MediaSize("cybercafe","CyberCafe paper",(p.width/25.4*1000).toInt(),(p.height/25.4*1000).toInt())
                val attributes=PrintAttributes.Builder().setMediaSize(media)
                    .setColorMode(if(p.color) PrintAttributes.COLOR_MODE_COLOR else PrintAttributes.COLOR_MODE_MONOCHROME)
                    .setMinMargins(PrintAttributes.Margins.NO_MARGINS)
                if(android.os.Build.VERSION.SDK_INT>=23) attributes.setDuplexMode(if(p.duplex) PrintAttributes.DUPLEX_MODE_LONG_EDGE else PrintAttributes.DUPLEX_MODE_NONE)
                val adapter=object:PrintDocumentAdapter(){
                    override fun onLayout(old:PrintAttributes?,new:PrintAttributes?,signal:CancellationSignal?,callback:LayoutResultCallback,extras:Bundle?){
                        if(signal?.isCanceled==true){callback.onLayoutCancelled();return}
                        callback.onLayoutFinished(PrintDocumentInfo.Builder(p.name).setContentType(PrintDocumentInfo.CONTENT_TYPE_DOCUMENT).setPageCount(PrintDocumentInfo.PAGE_COUNT_UNKNOWN).build(),old!=new)
                    }
                    override fun onWrite(pages:Array<out PageRange>,destination:ParcelFileDescriptor,signal:CancellationSignal?,callback:WriteResultCallback){
                        if(signal?.isCanceled==true){callback.onWriteCancelled();return}
                        try {
                            FileOutputStream(destination.fileDescriptor).use{it.write(bytes)}
                            if(signal?.isCanceled==true)callback.onWriteCancelled() else callback.onWriteFinished(arrayOf(PageRange.ALL_PAGES))
                        }catch(e:Exception){callback.onWriteFailed("Could not write PDF")}
                    }
                }
                val job=manager.print(p.name,adapter,attributes.build())
                invoke.resolveObject(jobKey(job.id) ?: throw IllegalStateException("Print job ID unavailable"))
            }catch(e:Exception){invoke.reject("Could not open Android print service. Enable a printer service in Settings.")}
        }
    }
    @Command
    fun printStatus(invoke:Invoke) {
        try {
            val id=invoke.parseArgs(Payload::class.java).id
            val manager=host.getSystemService(PrintManager::class.java)
            val job=manager.printJobs.firstOrNull { jobKey(it.id)==id }
            invoke.resolveObject(when {job==null->"submitted";job.isCompleted->"completed";job.isCancelled->"cancelled";job.isFailed->"failed";else->"submitted"})
        }catch(e:Exception){invoke.resolveObject("submitted")}
    }
}
