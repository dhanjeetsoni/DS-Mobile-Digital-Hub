package app.jaiambey.printer

import android.Manifest
import android.app.Activity
import android.app.AlertDialog
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothManager
import android.os.Build
import android.content.pm.PackageManager
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.Permission
import app.tauri.annotation.PermissionCallback
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.Plugin
import java.io.IOException
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

private const val MAX_RECEIPT_BYTES = 262144
private const val PRINTER_PERMISSION = "counterPrinter"
private val SERIAL_PORT_UUID = UUID.fromString("00001101-0000-1000-8000-00805f9b34fb")

@InvokeArg
class ReceiptArguments {
    var bytes: List<Int> = emptyList()
}

@TauriPlugin(permissions = [Permission(
    strings = [Manifest.permission.BLUETOOTH_CONNECT], alias = PRINTER_PERMISSION
)])
class CounterPrinterPlugin(private val host: Activity) : Plugin(host) {
    private val busy = AtomicBoolean(false)
    private val timeout = Executors.newSingleThreadScheduledExecutor()

    @Command
    fun printReceipt(invoke: Invoke) {
        if (!busy.compareAndSet(false, true)) {
            invoke.reject("The printer is busy. Wait for the current receipt.")
            return
        }
        host.runOnUiThread {
            try {
                if (host.isFinishing || host.isDestroyed) {
                    reject(invoke, "Open the receipt again to choose a printer.")
                } else if (!canConnect()) {
                    requestPermissionForAlias(PRINTER_PERMISSION, invoke, "onPrinterPermission")
                } else {
                    choosePrinter(invoke)
                }
            } catch (_: Exception) {
                reject(invoke, "Could not open Bluetooth permissions.")
            }
        }
    }

    @PermissionCallback
    fun onPrinterPermission(invoke: Invoke) {
        if (canConnect()) choosePrinter(invoke)
        else reject(invoke, "Allow Nearby devices access to print over Bluetooth.")
    }

    private fun canConnect(): Boolean {
        return Build.VERSION.SDK_INT < 31 ||
            host.checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) ==
                PackageManager.PERMISSION_GRANTED
    }

    private fun choosePrinter(invoke: Invoke) {
        try {
            val values = invoke.parseArgs(ReceiptArguments::class.java).bytes
            if (values.isEmpty() || values.size > MAX_RECEIPT_BYTES || values.any { it !in 0..255 }) {
                reject(invoke, "The receipt is empty or over the printer's size limit.")
                return
            }
            val adapter = host.getSystemService(BluetoothManager::class.java)?.adapter
            if (adapter == null || !adapter.isEnabled) {
                reject(invoke, "Turn on Bluetooth and pair the receipt printer in Android Settings.")
                return
            }
            val devices = adapter.bondedDevices.map { device ->
                val label = device.name?.takeIf { it.isNotBlank() } ?: "Paired device"
                device to (label + " · " + device.address.takeLast(5))
            }.sortedBy { it.second }
            if (devices.isEmpty()) {
                reject(invoke, "Pair a Bluetooth receipt printer in Android Settings first.")
                return
            }
            val bytes = ByteArray(values.size) { values[it].toByte() }
            AlertDialog.Builder(host)
                .setTitle("Choose a paired receipt printer")
                .setItems(devices.map { it.second }.toTypedArray()) { _, index ->
                    Thread { send(invoke, devices[index].first, bytes) }.start()
                }
                .setNegativeButton("Cancel") { _, _ -> reject(invoke, "Print cancelled.") }
                .setOnCancelListener { reject(invoke, "Print cancelled.") }
                .show()
        } catch (_: Exception) {
            reject(invoke, "Could not open the paired printer list. Check Bluetooth and Nearby devices access.")
        }
    }

    private fun send(invoke: Invoke, device: BluetoothDevice, bytes: ByteArray) {
        var writing = false
        try {
            device.createRfcommSocketToServiceRecord(SERIAL_PORT_UUID).use { socket ->
                val deadline = timeout.schedule({
                    try { socket.close() } catch (_: IOException) {}
                }, 15, TimeUnit.SECONDS)
                try {
                    socket.connect()
                    val stream = socket.outputStream
                    writing = true
                    stream.write(bytes)
                    stream.flush()
                } finally {
                    deadline.cancel(false)
                }
            }
            busy.set(false)
            invoke.resolve()
        } catch (_: Exception) {
            val message = if (writing) {
                "Print delivery could not be confirmed. Check the paper before reprinting."
            } else {
                "Could not connect to that printer. Check power, pairing and Bluetooth Serial Port support."
            }
            reject(invoke, message)
        }
    }

    private fun reject(invoke: Invoke, reason: String) {
        busy.set(false)
        invoke.reject(reason)
    }
}
