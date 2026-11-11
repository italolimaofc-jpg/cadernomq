export async function nativeFeedback(result: 'success' | 'warning' | 'error'): Promise<void> {
  try {
    const { Capacitor } = await import('@capacitor/core');
    if (!Capacitor.isNativePlatform()) return;
    const { Haptics, NotificationType } = await import('@capacitor/haptics');
    const type = result === 'success' ? NotificationType.Success : result === 'error' ? NotificationType.Error : NotificationType.Warning;
    await Haptics.notification({ type });
  } catch {
    // Vibration must never interrupt answering or saving.
  }
}