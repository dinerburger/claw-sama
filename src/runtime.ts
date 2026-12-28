import { createPluginRuntimeStore } from "openclaw/plugin-sdk/runtime-store";
import type { PluginRuntime } from "openclaw/plugin-sdk/runtime-store";

const { setRuntime: setClawSamaRuntime, getRuntime: getClawSamaRuntime } =
  createPluginRuntimeStore<PluginRuntime>(
    "Claw Sama runtime not initialized - plugin not registered",
  );

export { getClawSamaRuntime, setClawSamaRuntime };
