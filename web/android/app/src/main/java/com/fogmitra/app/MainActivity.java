package com.fogmitra.app;

import android.os.Bundle;
import android.webkit.WebSettings;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(SmsPlugin.class); // crash SMS from the driver's own SIM
        registerPlugin(RadioPlugin.class); // offline relay over Bluetooth LE
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);

        // FogMitra is laid out for the phone's width: the WebView must never zoom.
        // Without useWideViewPort the WebView ignores the page's viewport tag
        // (width=device-width, maximum-scale=1, user-scalable=no), and with zoom
        // support on it can still zoom by itself (double tap, focused field) and
        // keep that zoom when you come back to the screen.
        WebSettings s = getBridge().getWebView().getSettings();
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
    }
}
