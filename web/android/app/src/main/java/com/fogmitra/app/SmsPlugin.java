package com.fogmitra.app;

import android.Manifest;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.telephony.TelephonyManager;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;

/**
 * Crash SMS: opens the phone's own Messages app with the alert text and the emergency
 * contacts already filled in, so one tap on Send texts them all from the driver's SIM.
 * No SMS permission: FogMitra never sends a text by itself, so Play Protect lets it install
 * from the website. It refuses emergency numbers: FogMitra never texts or calls 112.
 */
@CapacitorPlugin(name = "FogSms")
public class SmsPlugin extends Plugin {

    /**
     * Whether this phone can text (telephony and a ready SIM in any slot), and whether Android
     * has granted location: the WebView's own permission check can't see the app's permissions.
     */
    @PluginMethod
    public void status(PluginCall call) {
        Context ctx = getContext();
        JSObject r = new JSObject();
        r.put("telephony", ctx.getPackageManager().hasSystemFeature(PackageManager.FEATURE_TELEPHONY_MESSAGING));
        r.put("simReady", anySimReady(ctx));
        r.put("location", ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED ? "granted" : "prompt");
        call.resolve(r);
    }

    /** Dual-SIM phones: a SIM in either slot counts. */
    private static boolean anySimReady(Context ctx) {
        TelephonyManager tm = (TelephonyManager) ctx.getSystemService(Context.TELEPHONY_SERVICE);
        if (tm == null) return false;
        int slots = Build.VERSION.SDK_INT >= Build.VERSION_CODES.R ? tm.getActiveModemCount() : tm.getPhoneCount();
        for (int i = 0; i < Math.max(1, slots); i++) {
            try { if (tm.getSimState(i) == TelephonyManager.SIM_STATE_READY) return true; } catch (Exception ignored) {}
        }
        return tm.getSimState() == TelephonyManager.SIM_STATE_READY;
    }

    /** compose({ numbers: string[], text }): opens Messages ready to send; resolves { opened, total }. */
    @PluginMethod
    public void compose(PluginCall call) {
        JSArray numbers = call.getArray("numbers");
        String text = call.getString("text");
        if (numbers == null || numbers.length() == 0 || text == null || text.isEmpty()) {
            call.reject("numbers and text are required", "BAD_INPUT");
            return;
        }
        ArrayList<String> list = new ArrayList<>();
        for (int i = 0; i < numbers.length() && list.size() < 5; i++) {
            String n = numbers.optString(i, "").replaceAll("[^0-9+]", "");
            if (n.length() >= 8 && !isEmergency(n) && !list.contains(n)) list.add(n);
        }
        if (list.isEmpty()) {
            call.reject("no valid numbers", "BAD_INPUT");
            return;
        }
        // Samsung Messages separates recipients with commas; Google Messages and most others with semicolons.
        String sep = "samsung".equalsIgnoreCase(Build.MANUFACTURER) ? "," : ";";
        Intent it = new Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:" + Uri.encode(String.join(sep, list), "+,;")));
        it.putExtra("sms_body", text);
        it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            getContext().startActivity(it);
        } catch (ActivityNotFoundException e) {
            call.reject("no SMS app on this phone", "NO_APP");
            return;
        }
        JSObject r = new JSObject();
        r.put("opened", true);
        r.put("total", list.size());
        call.resolve(r);
    }

    /** 112, 100, 101, 102, 108, 911 and the like: never texted by FogMitra. */
    static boolean isEmergency(String n) {
        String d = n.replace("+", "");
        return d.length() <= 4;
    }
}
