import { describe, expect, it } from 'vitest';
import { handleNativeBack, registerNativeBack } from '@/lib/native-back';
describe('Android Back', () => {
  it('closes the latest overlay before navigating', () => {
    const calls: string[] = [];
    const first = registerNativeBack(() => calls.push('edit'));
    const second = registerNativeBack(() => calls.push('duplicates'));
    expect(handleNativeBack()).toBe(true);
    expect(calls).toEqual(['duplicates']);
    second();
    expect(handleNativeBack()).toBe(true);
    expect(calls).toEqual(['duplicates', 'edit']);
    first();
    expect(handleNativeBack()).toBe(false);
  });
});