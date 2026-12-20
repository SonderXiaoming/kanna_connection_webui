<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import axios from "axios";
import { ElNotification } from "element-plus";
import {
  notification_settings_api,
  notification_stream_api,
} from "@/globals/api";
import type {
  NotificationEvent,
  NotificationSetting,
} from "@/globals/apimodels";

const route = useRoute();
const router = useRouter();
let eventSource: EventSource | null = null;
let generation = 0;
let settingsController: AbortController | null = null;
let retryTimer: number | null = null;
const authenticatedPage = computed(
  () => route.path !== "/" && route.path !== "/login"
);

function closeStream() {
  eventSource?.close();
  eventSource = null;
}

function openTarget(url?: string) {
  if (url) router.push(url);
}

function deliver(event: NotificationEvent, delivery: number) {
  if (event.type === "ready") return;
  const title = event.title || "通知有更新";
  const body = event.body || "点击查看最新内容";
  let systemDelivered = false;

  if (
    delivery > 0 &&
    "Notification" in window &&
    Notification.permission === "granted"
  ) {
    try {
      const notification = new Notification(title, {
        body,
        tag: `${event.type}-${event.group_id || "system"}`,
      });
      notification.onclick = () => {
        window.focus();
        openTarget(event.url);
        notification.close();
      };
      systemDelivered = true;
    } catch {
      systemDelivered = false;
    }
  }

  if (delivery === 0 || delivery === 2 || !systemDelivered) {
    ElNotification({
      title,
      message: body,
      type: "info",
      duration: 8000,
      onClick: () => openTarget(event.url),
    });
  }
}

async function refreshStream() {
  if (retryTimer) window.clearTimeout(retryTimer);
  retryTimer = null;
  const currentGeneration = ++generation;
  settingsController?.abort();
  settingsController = null;
  closeStream();
  if (!authenticatedPage.value) return;
  const controller = new AbortController();
  settingsController = controller;

  try {
    const response = await axios.get<NotificationSetting>(
      notification_settings_api,
      { withCredentials: true, signal: controller.signal, timeout: 15000 }
    );
    if (currentGeneration !== generation || !response.data.enabled) return;

    const delivery = response.data.delivery;
    eventSource = new EventSource(notification_stream_api, {
      withCredentials: true,
    });
    eventSource.onmessage = (message) => {
      try {
        deliver(JSON.parse(message.data) as NotificationEvent, delivery);
      } catch {
        // 忽略单条格式错误的事件，后续事件仍可继续接收。
      }
    };
  } catch (error) {
    if (
      currentGeneration === generation &&
      authenticatedPage.value &&
      !axios.isCancel(error) &&
      !(axios.isAxiosError(error) && error.response?.status === 401)
    ) {
      retryTimer = window.setTimeout(() => void refreshStream(), 30000);
    }
  } finally {
    if (settingsController === controller) settingsController = null;
  }
}

function settingsChanged() {
  void refreshStream();
}

watch(authenticatedPage, refreshStream);
onMounted(() => {
  window.addEventListener("notification-settings-changed", settingsChanged);
  void refreshStream();
});
onBeforeUnmount(() => {
  generation += 1;
  if (retryTimer) window.clearTimeout(retryTimer);
  settingsController?.abort();
  closeStream();
  window.removeEventListener("notification-settings-changed", settingsChanged);
});
</script>

<template></template>
