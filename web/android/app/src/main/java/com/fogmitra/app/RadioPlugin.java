package com.fogmitra.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothManager;
import android.bluetooth.le.AdvertiseCallback;
import android.bluetooth.le.AdvertiseData;
import android.bluetooth.le.AdvertiseSettings;
import android.bluetooth.le.BluetoothLeAdvertiser;
import android.bluetooth.le.BluetoothLeScanner;
import android.bluetooth.le.ScanCallback;
import android.bluetooth.le.ScanFilter;
import android.bluetooth.le.ScanRecord;
import android.bluetooth.le.ScanResult;
import android.bluetooth.le.ScanSettings;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.IntentFilter;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Offline relay over Bluetooth LE: broadcasts FogMitra hazard packets and listens for them,
 * with no pairing and no connection. Classic 31-byte broadcasts only, so phones without
 * Bluetooth 5 extended advertising take part too. The packet format lives in the app
 * (packages/geo/src/radio.ts); this add-on only moves bytes.
 */
@CapacitorPlugin(
    name = "FogRadio",
    permissions = {
        @Permission(alias = "nearby", strings = {
            Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_ADVERTISE, Manifest.permission.BLUETOOTH_CONNECT,
        }),
    }
)
public class RadioPlugin extends Plugin {

    /** Bluetooth SIG id reserved for testing; the packet's first byte marks it as ours. */
    private static final int COMPANY_ID = 0xFFFF;
    private static final byte MAGIC = (byte) 0xF1;

    private final Map<String, AdvertiseCallback> adverts = new HashMap<>();
    private ScanCallback scanCallback;

    /** Bluetooth switched off drops every broadcast and the scan: tell the app, which restarts them when it is back. */
    private final BroadcastReceiver stateReceiver = new BroadcastReceiver() {
        @Override public void onReceive(Context c, Intent i) {
            int s = i.getIntExtra(BluetoothAdapter.EXTRA_STATE, BluetoothAdapter.ERROR);
            if (s == BluetoothAdapter.STATE_TURNING_OFF || s == BluetoothAdapter.STATE_OFF) {
                adverts.clear();
                scanCallback = null;
                notifyListeners("bluetooth", new JSObject().put("on", false));
            } else if (s == BluetoothAdapter.STATE_ON) {
                notifyListeners("bluetooth", new JSObject().put("on", true));
            }
        }
    };

    @Override
    public void load() {
        ContextCompat.registerReceiver(getContext(), stateReceiver, new IntentFilter(BluetoothAdapter.ACTION_STATE_CHANGED), ContextCompat.RECEIVER_EXPORTED);
    }

    private BluetoothAdapter adapter() {
        BluetoothManager bm = (BluetoothManager) getContext().getSystemService(Context.BLUETOOTH_SERVICE);
        return bm == null ? null : bm.getAdapter();
    }

    /** "Nearby devices" exists from Android 12; before that, location permission covers scanning. */
    private boolean permitted() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            return ContextCompat.checkSelfPermission(getContext(), Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
        }
        return getPermissionState("nearby") == PermissionState.GRANTED;
    }

    private String permissionName() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return permitted() ? "granted" : "prompt";
        PermissionState s = getPermissionState("nearby");
        return s == PermissionState.GRANTED ? "granted" : s == PermissionState.DENIED ? "denied" : "prompt";
    }

    /** status(): { supported, enabled, permission, scanning, advertising } */
    @PluginMethod
    public void status(PluginCall call) {
        BluetoothAdapter a = adapter();
        boolean le = getContext().getPackageManager().hasSystemFeature(PackageManager.FEATURE_BLUETOOTH_LE);
        JSObject r = new JSObject();
        r.put("supported", a != null && le);
        r.put("enabled", a != null && a.isEnabled());
        r.put("permission", permissionName());
        r.put("scanning", scanCallback != null);
        r.put("advertising", adverts.size());
        call.resolve(r);
    }

    /** Shows Android's "Allow FogMitra to find nearby devices?" prompt. */
    @PluginMethod
    public void request(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S || permitted()) {
            JSObject r = new JSObject();
            r.put("permission", permissionName());
            call.resolve(r);
            return;
        }
        requestPermissionForAlias("nearby", call, "nearbyResult");
    }

    @PermissionCallback
    private void nearbyResult(PluginCall call) {
        JSObject r = new JSObject();
        r.put("permission", permissionName());
        call.resolve(r);
    }

    /** Shows Android's "Turn on Bluetooth?" dialog. */
    @SuppressLint("MissingPermission")
    @PluginMethod
    public void enable(PluginCall call) {
        if (!permitted()) { call.reject("Nearby devices permission not granted", "NO_PERMISSION"); return; }
        try {
            getActivity().startActivity(new Intent(BluetoothAdapter.ACTION_REQUEST_ENABLE));
            call.resolve();
        } catch (Exception e) {
            call.reject("can't ask to turn on Bluetooth", "NO_DIALOG");
        }
    }

    /** startScan(): reports every FogMitra packet heard as a "packet" event { hex, rssi }. */
    @SuppressLint("MissingPermission")
    @PluginMethod
    public void startScan(PluginCall call) {
        BluetoothAdapter a = adapter();
        if (a == null || !a.isEnabled()) { call.reject("Bluetooth is off", "OFF"); return; }
        if (!permitted()) { call.reject("Nearby devices permission not granted", "NO_PERMISSION"); return; }
        BluetoothLeScanner scanner = a.getBluetoothLeScanner();
        if (scanner == null) { call.reject("no Bluetooth LE scanner", "UNSUPPORTED"); return; }
        if (scanCallback != null) { call.resolve(); return; }
        List<ScanFilter> filters = new ArrayList<>();
        filters.add(new ScanFilter.Builder().setManufacturerData(COMPANY_ID, new byte[] { MAGIC }, new byte[] { (byte) 0xFF }).build());
        ScanSettings.Builder sb = new ScanSettings.Builder()
            .setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY)
            .setReportDelay(0)
            .setCallbackType(ScanSettings.CALLBACK_TYPE_ALL_MATCHES)
            .setMatchMode(ScanSettings.MATCH_MODE_AGGRESSIVE)
            .setNumOfMatches(ScanSettings.MATCH_NUM_MAX_ADVERTISEMENT);
        scanCallback = new ScanCallback() {
            @Override public void onScanResult(int type, ScanResult result) { report(result); }
            @Override public void onBatchScanResults(List<ScanResult> results) { for (ScanResult r : results) report(r); }
            @Override public void onScanFailed(int errorCode) {
                scanCallback = null;
                JSObject e = new JSObject();
                e.put("error", "scan failed: " + errorCode);
                notifyListeners("radioError", e);
            }
        };
        try {
            scanner.startScan(filters, sb.build(), scanCallback);
            call.resolve();
        } catch (Exception e) {
            scanCallback = null;
            call.reject("scan failed: " + e.getMessage(), "SCAN_FAILED");
        }
    }

    private void report(ScanResult result) {
        ScanRecord rec = result.getScanRecord();
        if (rec == null) return;
        byte[] data = rec.getManufacturerSpecificData(COMPANY_ID);
        if (data == null || data.length == 0 || data[0] != MAGIC) return;
        JSObject e = new JSObject();
        e.put("hex", hex(data));
        e.put("rssi", result.getRssi());
        notifyListeners("packet", e);
    }

    /** advertise({ id, hex }): broadcasts these bytes until stopped; the same id replaces its old broadcast. */
    @SuppressLint("MissingPermission")
    @PluginMethod
    public void advertise(PluginCall call) {
        String id = call.getString("id");
        String hexData = call.getString("hex");
        if (id == null || hexData == null) { call.reject("id and hex are required", "BAD_INPUT"); return; }
        BluetoothAdapter a = adapter();
        if (a == null || !a.isEnabled()) { call.reject("Bluetooth is off", "OFF"); return; }
        if (!permitted()) { call.reject("Nearby devices permission not granted", "NO_PERMISSION"); return; }
        BluetoothLeAdvertiser adv = a.getBluetoothLeAdvertiser();
        if (adv == null) { call.reject("this phone can't broadcast over Bluetooth LE", "UNSUPPORTED"); return; }
        stopOne(id);
        AdvertiseSettings settings = new AdvertiseSettings.Builder()
            .setAdvertiseMode(AdvertiseSettings.ADVERTISE_MODE_LOW_LATENCY)
            .setTxPowerLevel(AdvertiseSettings.ADVERTISE_TX_POWER_HIGH)
            .setConnectable(false)
            .setTimeout(0)
            .build();
        AdvertiseData data = new AdvertiseData.Builder()
            .setIncludeDeviceName(false)
            .setIncludeTxPowerLevel(false)
            .addManufacturerData(COMPANY_ID, bytes(hexData))
            .build();
        AdvertiseCallback cb = new AdvertiseCallback() {
            @Override public void onStartSuccess(AdvertiseSettings s) { call.resolve(); }
            @Override public void onStartFailure(int errorCode) {
                adverts.remove(id);
                call.reject("broadcast failed: " + errorCode, "ADVERTISE_" + errorCode);
            }
        };
        adverts.put(id, cb);
        try {
            adv.startAdvertising(settings, data, cb);
        } catch (Exception e) {
            adverts.remove(id);
            call.reject("broadcast failed: " + e.getMessage(), "ADVERTISE_FAILED");
        }
    }

    @PluginMethod
    public void stopAdvertise(PluginCall call) {
        stopOne(call.getString("id", ""));
        call.resolve();
    }

    /** stop(): stops listening and every broadcast. */
    @PluginMethod
    public void stop(PluginCall call) {
        stopAll();
        call.resolve();
    }

    @SuppressLint("MissingPermission")
    private void stopOne(String id) {
        AdvertiseCallback cb = adverts.remove(id);
        BluetoothAdapter a = adapter();
        if (cb == null || a == null || a.getBluetoothLeAdvertiser() == null) return;
        try { a.getBluetoothLeAdvertiser().stopAdvertising(cb); } catch (Exception ignored) {}
    }

    @SuppressLint("MissingPermission")
    private void stopAll() {
        for (String id : new ArrayList<>(adverts.keySet())) stopOne(id);
        BluetoothAdapter a = adapter();
        if (scanCallback != null && a != null && a.getBluetoothLeScanner() != null) {
            try { a.getBluetoothLeScanner().stopScan(scanCallback); } catch (Exception ignored) {}
        }
        scanCallback = null;
    }

    @Override
    protected void handleOnDestroy() {
        stopAll();
        try { getContext().unregisterReceiver(stateReceiver); } catch (Exception ignored) {}
    }

    private static String hex(byte[] b) {
        StringBuilder sb = new StringBuilder(b.length * 2);
        for (byte x : b) sb.append(String.format("%02x", x & 0xff));
        return sb.toString();
    }

    private static byte[] bytes(String hex) {
        String h = hex.replaceAll("[^0-9a-fA-F]", "");
        byte[] out = new byte[h.length() / 2];
        for (int i = 0; i < out.length; i++) out[i] = (byte) Integer.parseInt(h.substring(i * 2, i * 2 + 2), 16);
        return out;
    }
}
