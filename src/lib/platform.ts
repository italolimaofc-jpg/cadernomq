import { Capacitor } from "@capacitor/core";

// Capacitor injects its bridge before the application bundle runs.
export const isNativeShell = Capacitor.isNativePlatform();
