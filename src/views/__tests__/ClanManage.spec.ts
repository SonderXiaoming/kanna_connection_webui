import { shallowMount, flushPromises, type VueWrapper } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import axios from "axios";
import { createRouter, createMemoryHistory, type Router } from "vue-router";
import ClanManage from "../ClanManage.vue";

function deferred() {
  let resolve!: (value: unknown) => void;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
const group = {
  group_id: 123,
  group_name: "测试公会",
  role: "员工",
  role_level: 1,
  member_count: 1,
  bot_online: true,
};
const operations = {
  role: "员工",
  role_level: 1,
  can_operate: false,
  accounts: [],
  kpis: [],
  monitor: {
    running: false,
    operator_id: null,
    operator_name: "",
    loop_num: 0,
    last_check: 0,
    error_count: 0,
    rank: 0,
    stage: "暂无",
  },
  subscribe_count: 0,
  apply_count: 0,
  tree_count: 0,
};

describe("ClanManage request lifecycle", () => {
  let wrapper: VueWrapper | undefined;
  let pending: ReturnType<typeof deferred>;
  let router: Router;
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    vi.clearAllMocks();
    Object.defineProperty(document, "hidden", {
      configurable: true,
      value: false,
    });
    router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: "/clans", component: ClanManage }],
    });
    await router.push({ path: "/clans", query: { tab: "operations" } });
    pending = deferred();
    vi.spyOn(axios, "get").mockImplementation((url) => {
      if (url.endsWith("/groups"))
        return Promise.resolve({
          data: { groups: [group], page: 1, total: 1, has_more: false },
        });
      return pending.promise as ReturnType<typeof axios.get>;
    });
  });
  afterEach(() => {
    wrapper?.unmount();
    wrapper = undefined;
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
  async function mountPage() {
    wrapper = shallowMount(ClanManage, {
      global: {
        plugins: [router],
        stubs: {
          ElIcon: true,
          ElTag: true,
          ElButton: true,
          ElInput: true,
          ElEmpty: true,
          ElSelect: true,
          ElOption: true,
          ElInputNumber: true,
          ElTable: true,
          ElTableColumn: true,
          ElProgress: true,
        },
        directives: {
          loading: (element, binding) =>
            element.setAttribute("data-loading", String(binding.value)),
        },
      },
    });
    await flushPromises();
    return wrapper;
  }
  const contentCalls = () =>
    vi.mocked(axios.get).mock.calls.filter(([url]) => !url.endsWith("/groups"));

  it("releases group rail while members are pending", async () => {
    await router.replace({ query: { tab: "members" } });
    const page = await mountPage();
    expect(page.find(".group-rail").attributes("data-loading")).toBe("false");
    expect(page.find(".workspace-body").attributes("data-loading")).toBe(
      "true"
    );
  });

  it("waits for completion before polling and keeps existing content usable", async () => {
    const page = await mountPage();
    await vi.advanceTimersByTimeAsync(25000);
    expect(contentCalls()).toHaveLength(1);
    pending.resolve({ data: operations });
    await flushPromises();
    pending = deferred();
    await vi.advanceTimersByTimeAsync(10000);
    expect(contentCalls()).toHaveLength(2);
    expect(page.find(".workspace-body").attributes("data-loading")).toBe(
      "false"
    );
    await vi.advanceTimersByTimeAsync(25000);
    expect(contentCalls()).toHaveLength(2);
  });

  it("pauses polling when hidden and aborts the active request on unmount", async () => {
    await mountPage();
    pending.resolve({ data: operations });
    await flushPromises();
    Object.defineProperty(document, "hidden", {
      configurable: true,
      value: true,
    });
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(30000);
    expect(contentCalls()).toHaveLength(1);
    pending = deferred();
    Object.defineProperty(document, "hidden", {
      configurable: true,
      value: false,
    });
    document.dispatchEvent(new Event("visibilitychange"));
    await flushPromises();
    expect(contentCalls()).toHaveLength(2);
    const signal = contentCalls()[1][1]?.signal;
    wrapper?.unmount();
    wrapper = undefined;
    expect(signal?.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(30000);
    expect(contentCalls()).toHaveLength(2);
  });

  it("cancels the previous tab request and ignores its late response", async () => {
    const page = await mountPage();
    const oldSignal = contentCalls()[0][1]?.signal;
    const oldRequest = pending;
    pending = deferred();
    await page.findAll(".workspace-tabs button")[0].trigger("click");
    await flushPromises();
    expect(oldSignal?.aborted).toBe(true);
    expect(contentCalls()[1][0]).toContain("/management");
    oldRequest.resolve({ data: operations });
    await flushPromises();
    expect(page.find(".workspace-body").attributes("data-loading")).toBe(
      "true"
    );
    pending.resolve({
      data: { group, members: [], can_manage_roles: false, can_operate: false },
    });
    await flushPromises();
    expect(page.find(".workspace-body").attributes("data-loading")).toBe(
      "false"
    );
  });
});
