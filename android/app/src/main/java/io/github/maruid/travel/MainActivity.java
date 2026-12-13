package io.github.maruid.travel;

import android.content.Intent;
import android.os.Bundle;
import android.webkit.WebSettings;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(TravelPlugin.class);
        super.onCreate(savedInstanceState);
        // 화면 크기(작게 · 더 작게): 웹의 viewport 설정을 따르게 함 (WebView 기본값은 무시)
        WebSettings web = getBridge().getWebView().getSettings();
        web.setUseWideViewPort(true);
        web.setLoadWithOverviewMode(true);
        takeShare(getIntent());
    }

    // 앱이 떠 있을 때 [공유]로 다시 들어옴 (launchMode singleTask)
    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        takeShare(intent);
    }

    // 구글 지도 등에서 [공유] → 여행 : 글(링크)을 TravelPlugin 에 맡김 → 웹이 getShared 로 꺼냄
    private void takeShare(Intent intent) {
        if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction())) return;
        String text = intent.getStringExtra(Intent.EXTRA_TEXT);
        if (text == null || text.trim().isEmpty()) return;
        TravelPlugin.onShared(text);
        intent.setAction(Intent.ACTION_MAIN);   // 화면을 돌려도 같은 공유를 두 번 받지 않게
    }
}
