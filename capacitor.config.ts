import type { CapacitorConfig } from "@capacitor/cli";

// Android app (Capacitor). The web build in client/dist is wrapped
// as-is: `bun run build && bunx cap sync android`, then build the APK
// from android/ (locally with Android Studio / Gradle, or through
// the "Build Android APK" GitHub Actions workflow).
const config: CapacitorConfig = {
  appId: "cv.setlifest.app",
  appName: "Setlifest",
  webDir: "client/dist",
  backgroundColor: "#06080D",
  android: {
    backgroundColor: "#06080D",
  },
};

export default config;
