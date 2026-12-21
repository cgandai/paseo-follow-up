import { useRef } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@getpaseo/plugin/client/ui";
import { settingMutation, type SettingSpec } from "./setting-mutation";

/** A setting written through `settingMutation` (client/setting-mutation.ts): shown in the click's frame, invariant 1143. */
export function useOptimisticSetting<D, I, R = D>(spec: SettingSpec<D, I, R>) {
  const cache = useQueryClient(); const toast = useToast();
  const out = useRef(0);
  return useMutation(settingMutation(cache, text => toast.error(text), out, spec));
}
