package com.cadernomq.app;

import android.net.ConnectivityManager;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;

import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;

import java.io.IOException;
import java.util.HashMap;
import java.util.Map;
import java.util.Objects;

public class MainActivity extends BridgeActivity {
    private static final String OFFLINE_PATH = "/_caderno_native_offline/";
    private static String offlineContentType(String file) {
        switch (file) {
            case "index.html": return "text/html";
            case "style.css": return "text/css";
            case "shell.js":
            case "viewer.js":
            case "store.js": return "text/javascript";
            case "wordmark.svg": return "image/svg+xml";
            default: return null;
        }
    }

    @Override
    protected void load() {
        super.load();
        String serverUrl = bridge.getServerUrl();
        if (serverUrl == null) return;
        Uri server = Uri.parse(serverUrl);
        String entry = server.getScheme() + "://" + server.getEncodedAuthority() + OFFLINE_PATH + "index.html";

        bridge.setWebViewClient(new BridgeWebViewClient(bridge) {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                String path = url.getPath();
                if (sameOrigin(server, url) && path != null && path.startsWith(OFFLINE_PATH) &&
                    request.getMethod().equals("GET") && url.getEncodedQuery() == null) {
                    String file = path.substring(OFFLINE_PATH.length());
                    String type = offlineContentType(file);
                    if (type != null) {
                        try {
                            Map<String, String> headers = new HashMap<>();
                            headers.put("Cache-Control", "no-store");
                            headers.put("X-Content-Type-Options", "nosniff");
                            headers.put("X-Caderno-Offline", "bundled-v1");
                            return new WebResourceResponse(type, "UTF-8", 200, "OK", headers,
                                getAssets().open("caderno-offline/" + file));
                        } catch (IOException error) {
                            android.util.Log.e("Caderno", "Falha ao abrir recurso offline do APK", error);
                        }
                    }
                }
                return super.shouldInterceptRequest(view, request);
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                Uri url = request.getUrl();
                String path = url.getPath();
                int code = error.getErrorCode();
                boolean networkFailure = !hasNetwork() || code == ERROR_HOST_LOOKUP ||
                    code == ERROR_CONNECT || code == ERROR_TIMEOUT || code == ERROR_IO;
                boolean appPath = path != null && !path.startsWith(OFFLINE_PATH) &&
                    !path.startsWith("/auth/") && !path.startsWith("/api/");
                if (request.isForMainFrame() && sameOrigin(server, url) && appPath && networkFailure &&
                    code != ERROR_FAILED_SSL_HANDSHAKE) {
                    view.loadUrl(entry + "#" + Uri.encode(path));
                    return;
                }
                super.onReceivedError(view, request, error);
            }
        });

        // The bundled entry keeps the server origin so it sees the same IndexedDB.
        if (!hasNetwork()) {
            bridge.getWebView().stopLoading();
            bridge.getWebView().loadUrl(entry);
        }
    }

    private boolean hasNetwork() {
        ConnectivityManager manager = getSystemService(ConnectivityManager.class);
        if (manager == null || manager.getActiveNetwork() == null) return false;
        NetworkCapabilities capabilities = manager.getNetworkCapabilities(manager.getActiveNetwork());
        return capabilities != null && capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
    }

    private static boolean sameOrigin(Uri server, Uri requested) {
        int serverPort = server.getPort() == -1 ? 443 : server.getPort();
        int requestPort = requested.getPort() == -1 ? 443 : requested.getPort();
        return "https".equals(server.getScheme()) && "https".equals(requested.getScheme()) &&
            serverPort == requestPort && Objects.equals(server.getHost(), requested.getHost());
    }
}
