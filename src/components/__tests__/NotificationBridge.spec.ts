import { shallowMount, flushPromises, type VueWrapper } from "@vue/test-utils";
import { createRouter, createMemoryHistory, type Router } from "vue-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import axios from "axios";
import NotificationBridge from "../NotificationBridge.vue";

class Stream {
  static instances: Stream[] = [];
  close = vi.fn();
  onmessage = null;
  constructor() {
    Stream.instances.push(this);
  }
}

describe("notification connection lifecycle", () => {
  let router: Router;
  let wrapper: VueWrapper | undefined;
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    Stream.instances = [];
    vi.stubGlobal("EventSource", Stream);
    vi.spyOn(axios, "get").mockResolvedValue({
      data: { enabled: true, delivery: 0 },
    });
    router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: "/:pathMatch(.*)*", component: { template: "<div />" } },
      ],
    });
    await router.push("/clans");
  });
  afterEach(() => {
    wrapper?.unmount();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });
  async function mountBridge() {
    wrapper = shallowMount(NotificationBridge, {
      global: { plugins: [router] },
    });
    await flushPromises();
  }
  it("retains the stream across tabs/pages and closes it on logout", async () => {
    await mountBridge();
    await router.push("/clans?group=123&tab=operations");
    await router.push("/usercenter?tab=notifications");
    await flushPromises();
    expect(axios.get).toHaveBeenCalledTimes(1);
    expect(Stream.instances).toHaveLength(1);
    await router.push("/login");
    await flushPromises();
    expect(Stream.instances[0].close).toHaveBeenCalledTimes(1);
    await router.push("/home");
    await flushPromises();
    expect(axios.get).toHaveBeenCalledTimes(2);
    expect(Stream.instances).toHaveLength(2);
  });
  it("reconnects when notification preferences change", async () => {
    await mountBridge();
    window.dispatchEvent(new Event("notification-settings-changed"));
    await flushPromises();
    expect(Stream.instances[0].close).toHaveBeenCalledTimes(1);
    expect(Stream.instances).toHaveLength(2);
  });
  it("retries temporary settings errors without relying on navigation", async () => {
    vi.mocked(axios.get).mockRejectedValueOnce(
      new Error("temporarily unavailable")
    );
    await mountBridge();
    expect(Stream.instances).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(30000);
    await flushPromises();
    expect(Stream.instances).toHaveLength(1);
  });
});
