# WebView / JS interface
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}

# pdfbox-android : charge des ressources par reflexion.
-keep class com.tom_roush.** { *; }
# Decodeur JPEG2000 optionnel et annotations absentes du runtime Android :
# references presentes dans le bytecode mais jamais utilisees ici.
-dontwarn com.gemalto.jp2.**
-dontwarn javax.annotation.concurrent.GuardedBy
