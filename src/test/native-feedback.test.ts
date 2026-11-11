import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ native: false, notification: vi.fn() }));
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => mocks.native } }));
vi.mock('@capacitor/haptics', () => ({ Haptics: { notification: mocks.notification }, NotificationType: { Success: 'SUCCESS', Warning: 'WARNING', Error: 'ERROR' } }));
import { nativeFeedback } from '@/lib/native';
describe('Native feedback', () => {
  beforeEach(() => { mocks.notification.mockReset(); mocks.native = true; });
  it('signals success for a correct answer', async () => {
    await nativeFeedback('success');
    expect(mocks.notification).toHaveBeenCalledWith({ type: 'SUCCESS' });
  });
  it('signals error for an incorrect answer', async () => {
    await nativeFeedback('error');
    expect(mocks.notification).toHaveBeenCalledWith({ type: 'ERROR' });
  });
  it('does not vibrate on the website', async () => {
    mocks.native = false;
    await nativeFeedback('success');
    expect(mocks.notification).not.toHaveBeenCalled();
  });
});