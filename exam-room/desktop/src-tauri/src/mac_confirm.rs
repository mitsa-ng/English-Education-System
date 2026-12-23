// wry 在 Mac 沒有接網頁的 confirm()，WKWebView 會當成按了取消，老師頁面的「結束考試」等按鈕就沒反應。
// 這裡幫 wry 的 UI delegate 補上這個方法，用系統對話框問老師。Windows 的 WebView2 本來就會跳。
use block2::Block;
use objc2::runtime::{AnyObject, Bool, Imp, Sel};
use objc2::{msg_send, sel, MainThreadMarker};
use objc2_app_kit::{NSAlert, NSAlertFirstButtonReturn};
use objc2_foundation::NSString;

unsafe extern "C-unwind" fn confirm(
    _this: *mut AnyObject,
    _cmd: Sel,
    _webview: *mut AnyObject,
    message: &NSString,
    _frame: *mut AnyObject,
    done: &Block<dyn Fn(Bool)>,
) {
    let alert = NSAlert::new(MainThreadMarker::new_unchecked());
    alert.setMessageText(message);
    alert.addButtonWithTitle(&NSString::from_str("確定"));
    alert.addButtonWithTitle(&NSString::from_str("取消"));
    done.call((Bool::new(alert.runModal() == NSAlertFirstButtonReturn),));
}

/// webview 是 WKWebView。要在主執行緒呼叫。
pub unsafe fn install(webview: *mut std::ffi::c_void) {
    let webview = webview as *mut AnyObject;
    let delegate: *mut AnyObject = msg_send![webview, UIDelegate];
    if delegate.is_null() {
        return;
    }
    let imp: Imp = std::mem::transmute(confirm as unsafe extern "C-unwind" fn(_, _, _, _, _, _));
    objc2::ffi::class_addMethod(
        objc2::ffi::object_getClass(delegate) as *mut _,
        sel!(webView:runJavaScriptConfirmPanelWithMessage:initiatedByFrame:completionHandler:),
        imp,
        c"v@:@@@@?".as_ptr(),
    );
    // WebKit 只在設定 delegate 時檢查它有哪些方法，所以重新設一次
    let _: () = msg_send![webview, setUIDelegate: delegate];
}
