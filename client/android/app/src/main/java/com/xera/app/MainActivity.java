package com.xera.app;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(XeraNotificationSettingsPlugin.class);
        registerPlugin(XeraLiveScreenPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
