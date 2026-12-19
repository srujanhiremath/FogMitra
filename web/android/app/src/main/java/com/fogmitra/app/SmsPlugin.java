package com.fogmitra.app;

import android.Manifest;
import android.app.Activity;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.telephony.SmsManager;
import android.telephony.SubscriptionManager;
import android.telephony.TelephonyManager;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import java.util.ArrayList;
import java.util.UUID;

/**
 * Sends the crash SMS from the driver's own SIM, silently, to their emergency contacts.
 * Only ever called by the app's own countdown, with numbers the driver typed in.
 * It refuses emergency numbers: FogMitra never texts or calls 112 by itself.
 */
@CapacitorPlugin(name = "FogSms", permissions = { @Permission(alias = "sms", strings = { Manifest.permission.SEND_SMS }) })
public class SmsPlugin extends Plugin {

    private static final String ACTION_SENT = "com.fogmitra.app.SMS_SENT";
    private static final long REPORT_TIMEOUT_MS = 20_000;

    /**
     * Whether this phone can send an SMS right now (telephony, a ready SIM in any slot, the
     * permission), and whether Android has granted location: the WebView's own permission
     * check can't see the app's Android permissions.
     */
    @PluginMethod
    public void status(PluginCall call) {
        Context ctx = getContext();
        boolean telephony = ctx.getPackageManager().hasSystemFeature(PackageManager.FEATURE_TELEPHONY_MESSAGING);
        JSObject r = new JSObject();
        r.put("telephony", telephony);
        r.put("simReady", anySimReady(ctx));
        PermissionState sms = getPermissionState("sms");
        r.put("permission", sms == PermissionState.GRANTED ? "granted" : sms == PermissionState.DENIED ? "denied" : "prompt");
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

    /**
     * The SIM to send from: the phone's default SMS SIM. On a dual-SIM phone set to "ask every
     * time" there is none, so use the default calling SIM, then the default SIM. No permission needed.
     */
    private static SmsManager smsManager(Context ctx) {
        int sub = SubscriptionManager.getDefaultSmsSubscriptionId();
        if (sub == SubscriptionManager.INVALID_SUBSCRIPTION_ID) sub = SubscriptionManager.getDefaultVoiceSubscriptionId();
        if (sub == SubscriptionManager.INVALID_SUBSCRIPTION_ID) sub = SubscriptionManager.getDefaultSubscriptionId();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            SmsManager base = ctx.getSystemService(SmsManager.class);
            if (base == null) return null;
            return sub == SubscriptionManager.INVALID_SUBSCRIPTION_ID ? base : base.createForSubscriptionId(sub);
        }
        return sub == SubscriptionManager.INVALID_SUBSCRIPTION_ID ? SmsManager.getDefault() : SmsManager.getSmsManagerForSubscriptionId(sub);
    }

    /** send({ numbers: string[], text }): one SMS (split if long) to each number; resolves with each one's result. */
    @PluginMethod
    public void send(PluginCall call) {
        if (getPermissionState("sms") != PermissionState.GRANTED) {
            call.reject("SMS permission not granted", "NO_PERMISSION");
            return;
        }
        JSArray numbers = call.getArray("numbers");
        String text = call.getString("text");
        if (numbers == null || numbers.length() == 0 || text == null || text.isEmpty()) {
            call.reject("numbers and text are required", "BAD_INPUT");
            return;
        }
        ArrayList<String> list = new ArrayList<>();
        for (int i = 0; i < numbers.length() && list.size() < 5; i++) {
            String n = numbers.optString(i, "").replaceAll("[^0-9+]", "");
            if (n.length() >= 8 && !isEmergency(n)) list.add(n);
        }
        if (list.isEmpty()) {
            call.reject("no valid numbers", "BAD_INPUT");
            return;
        }

        Context ctx = getContext();
        SmsManager sms = smsManager(ctx);
        if (sms == null) {
            call.reject("this phone cannot send SMS", "NO_SMS");
            return;
        }

        String batch = UUID.randomUUID().toString();
        int total = list.size();
        String[] status = new String[total]; // null until the system reports it
        Handler main = new Handler(Looper.getMainLooper());
        final boolean[] done = { false };

        BroadcastReceiver receiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context c, Intent intent) {
                if (!batch.equals(intent.getStringExtra("batch"))) return;
                int i = intent.getIntExtra("index", -1);
                if (i < 0 || i >= total) return;
                boolean ok = getResultCode() == Activity.RESULT_OK;
                // A long text is several parts: the number fails if any part fails.
                if (status[i] == null || "sent".equals(status[i])) status[i] = ok ? "sent" : "failed:" + getResultCode();
                if (allReported(status)) finish(call, list, status, this, done);
            }
        };
        ContextCompat.registerReceiver(ctx, receiver, new IntentFilter(ACTION_SENT), ContextCompat.RECEIVER_NOT_EXPORTED);
        main.postDelayed(() -> finish(call, list, status, receiver, done), REPORT_TIMEOUT_MS);

        for (int i = 0; i < total; i++) {
            try {
                ArrayList<String> parts = sms.divideMessage(text);
                ArrayList<PendingIntent> sent = new ArrayList<>();
                for (int p = 0; p < parts.size(); p++) {
                    Intent it = new Intent(ACTION_SENT).setPackage(ctx.getPackageName());
                    it.putExtra("batch", batch).putExtra("index", i);
                    sent.add(PendingIntent.getBroadcast(ctx, (batch.hashCode() & 0xffff) * 64 + i * 8 + p, it, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
                }
                if (parts.size() == 1) sms.sendTextMessage(list.get(i), null, parts.get(0), sent.get(0), null);
                else sms.sendMultipartTextMessage(list.get(i), null, parts, sent, null);
            } catch (Exception e) {
                status[i] = "failed:" + e.getClass().getSimpleName();
            }
        }
        if (allReported(status)) finish(call, list, status, receiver, done);
    }

    private static boolean allReported(String[] status) {
        for (String s : status) if (s == null) return false;
        return true;
    }

    private void finish(PluginCall call, ArrayList<String> list, String[] status, BroadcastReceiver receiver, boolean[] done) {
        synchronized (done) {
            if (done[0]) return;
            done[0] = true;
        }
        try { getContext().unregisterReceiver(receiver); } catch (Exception ignored) {}
        JSArray results = new JSArray();
        int sent = 0;
        for (int i = 0; i < list.size(); i++) {
            String s = status[i] == null ? "pending" : status[i];
            if ("sent".equals(s)) sent++;
            JSObject o = new JSObject();
            o.put("index", i);
            o.put("status", s);
            results.put(o);
        }
        JSObject r = new JSObject();
        r.put("sent", sent);
        r.put("total", list.size());
        r.put("results", results);
        call.resolve(r);
    }

    /** 112, 100, 101, 102, 108, 911 and the like: never texted by FogMitra. */
    static boolean isEmergency(String n) {
        String d = n.replace("+", "");
        return d.length() <= 4;
    }
}
