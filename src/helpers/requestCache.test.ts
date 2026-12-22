import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  clearRequestCache,
  remember,
  REQUEST_CACHE_MAX_ENTRIES,
  REQUEST_CACHE_TTL_MS,
} from "@/helpers/requestCache";

describe("remember", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    clearRequestCache();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("asks the source once while the answer is fresh, then again once it expires", async () => {
    const load = vi.fn().mockResolvedValue("answer");

    expect(await remember("key", load)).toBe("answer");
    vi.advanceTimersByTime(REQUEST_CACHE_TTL_MS - 1);
    expect(await remember("key", load)).toBe("answer");
    expect(load).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(1);
    await remember("key", load);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("keeps an empty answer, which is not a failure", async () => {
    const load = vi.fn().mockResolvedValue(null);

    await remember("key", load);
    expect(await remember("key", load)).toBeNull();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("retries a failed request on the next call", async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error("503")).mockResolvedValue("answer");

    await expect(remember("key", load)).rejects.toThrow("503");
    expect(await remember("key", load)).toBe("answer");
  });

  it("does not store what an aborted request returned", async () => {
    const controller = new AbortController();
    const load = vi.fn().mockImplementationOnce(async () => {
      controller.abort();
      return "partial";
    }).mockResolvedValue("complete");

    await remember("key", load, controller.signal);
    expect(await remember("key", load)).toBe("complete");
  });

  it("evicts the least recently used answer when full", async () => {
    const load = vi.fn().mockResolvedValue("answer");
    for (let i = 0; i < REQUEST_CACHE_MAX_ENTRIES; i++) await remember(`key${i}`, load);
    await remember("key0", load); // now the most recent, so key1 is the one to go
    await remember("extra", load);
    load.mockClear();

    await remember("key0", load);
    expect(load).not.toHaveBeenCalled();
    await remember("key1", load);
    expect(load).toHaveBeenCalledTimes(1);
  });
});
