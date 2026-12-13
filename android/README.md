# CubeBricks Android

Android 子項目共用倉庫的 `src/`。Gradle 會在打包時同步編輯器。Android 端可離線編輯，並透過系統檔案選擇器匯入、導出和選擇項目資料夾。

## 編譯與安裝

使用 JDK 17 或 21，並安裝 Android SDK Platform 35。第一次開啟可在 Android Studio 匯入 `android/`，或在 `android/local.properties` 設定 `sdk.dir`。本機測試 SDK 位於倉庫下的 `build/android-sdk/`。

```powershell
cd android
.\gradlew.bat :app:assembleDebug
adb install -r .\app\build\outputs\apk\debug\app-debug.apk
```

本機測試用的模擬器為 `CubeBricks_API_35`。在倉庫根目錄執行以下指令可在前次模擬器關閉後重新啟動。

```powershell
$env:ANDROID_HOME = (Resolve-Path build/android-sdk).Path
$env:ANDROID_AVD_HOME = (Resolve-Path build/android-avd).Path
$env:ANDROID_USER_HOME = (Resolve-Path build/android-user).Path
& .\build\android-sdk\emulator\emulator.exe '@CubeBricks_API_35' -gpu host
```

本機 AOSP 測試映像的 WebView 124 需要 `--ignore-gpu-blocklist` 才會在模擬器中開啟 WebGL。已將此旗標設在 `CubeBricks_API_35` 的 WebView 除錯環境。旗標的適用條件見 [Chromium WebView 文件](https://chromium.googlesource.com/chromium/src/+/HEAD/android_webview/docs/commandline-flags.md)。

## 手機介面

- 直向預設將主視窗、並排的左右停靠區、全寬底部按 2:1:1 分配。可拖動兩條分隔線調整高度。橫向的左右停靠區放在主視窗兩側，時間軸可放在底部。
- 三處停靠區可獨立摺疊，空區和摺疊區會讓出空間。拖卡片靠近已隱藏的停靠區邊緣時，主題色落點會顯示可停靠的位置。
- 直向的每個停靠區預設使用一組卡片標籤，拖動標籤可將單張卡片拆出來。
- 手機介面的基準比例為 62.5%。「設定 → 外觀 → 介面縮放」可再調整工具列、按鈕和卡片頭部的尺寸。
- 編輯器以沉浸式全螢幕顯示。從螢幕邊緣滑入可暫時喚出 Android 狀態列與導覽列。
- 兩個方向的卡片位置、堆疊與摺疊狀態各自保存。到「設定 → 編輯」可分別指定兩個旋轉方向的目標模式，預設兩邊都維持目前模式。
- 主視窗單指點選、拖操作手柄，拖空白處轉動視角。雙指可平移和捏合縮放，快觸兩指可撤銷，快觸三指可重做。方框按鈕切換框選模式，S／C／A 分別切換 Shift／Ctrl／Alt。
- 第一次「保存」時可授權 Android 項目資料夾。之後直接更新該處的 `.cbmodel`，可從首頁再次打開。桌面版 CBMODEL v2 可匯入目前快照與內嵌資產，手機快速保存目前保留項目快照。

## 瀏覽器預覽

在倉庫根目錄執行 `npm run preview`，再開啟 [手機介面預覽](http://127.0.0.1:8765/?mobile=1)。使用瀏覽器裝置模擬調整方向。Android 檔案選擇器需要在 APK 內測試。
