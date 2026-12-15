import { useEffect, useState, type ReactNode } from "react";
import { View } from "react-native";
import { Field } from "./field";
import { useText } from "./i18n";
import { Pressable, Text } from "./text";
import { Button, text, type Theme } from "./kit";
import { Icon } from "@getpaseo/plugin/client/ui";
import type { SourcesChange, SourcesView } from "../shared/brief-sources";

/**
 * The MCP endpoint (server/http-mcp.ts, docs/morning-brief.md#the-mcp-endpoint), under Connections: one Streamable
 * HTTP MCP endpoint sources are read from first. Folded; its line says whether reads go through it and how many, or
 * why it couldn't serve. The fields take a URL, a key file path (never the key) and the key's header; Save checks
 * the file and asks the endpoint at once. The same setting is `set_compass` `inputs.endpoint` (agent parity).
 */
export function EndpointFold({ data, busy, onChange, warn, theme, compact }: { data: SourcesView; busy: boolean; onChange: (change: SourcesChange) => void; warn: (line: string) => ReactNode; theme: Theme; compact: boolean }) {
  const tr = useText();
  const c = theme.colors; const t = text(c, compact);
  const hosts = data.hosts;
  const set = hosts?.endpoint ?? null;
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState(set?.url ?? ""); const [keyFile, setKeyFile] = useState(set?.keyFile ?? ""); const [header, setHeader] = useState(set?.header ?? "Authorization");
  useEffect(() => { setUrl(set?.url ?? ""); setKeyFile(set?.keyFile ?? ""); setHeader(set?.header ?? "Authorization"); }, [set?.url, set?.keyFile, set?.header]);
  const line = !set ? tr("compass.endpoint.off") : hosts?.served === "http" ? tr("compass.endpoint.readsThrough", { count: hosts.reads.http }) : null;
  const field = (label: string, value: string, onText: (v: string) => void, hint?: string) => <View style={{ gap: 4 }}>
    <Text style={[t.meta, { color: c.foreground }]}>{label}</Text>
    <Field accessibilityLabel={label} value={value} onChangeText={onText} autoCapitalize="none" autoCorrect={false} placeholderTextColor={c.foregroundMuted}
      style={{ borderWidth: 1, borderColor: c.border, borderRadius: 6, paddingHorizontal: 8, paddingVertical: compact ? 10 : 6, color: c.foreground, fontFamily: "monospace" }} />
    {hint && <Text style={t.meta}>{hint}</Text>}
  </View>;
  return <View style={{ gap: 6 }}>
    <Pressable accessibilityRole="button" aria-expanded={open} accessibilityState={{ expanded: open }} onPress={() => setOpen(v => !v)}
      style={{ flexDirection: "row", alignItems: "center", gap: 4, alignSelf: "flex-start", minHeight: compact ? 44 : 24 }}>
      <Text style={[t.meta, { color: c.foreground, fontWeight: "600" }]}>{tr("compass.endpoint.title")}</Text>
      <Icon name={open ? "ChevronUp" : "ChevronDown"} size={13} color={c.foregroundMuted} />
    </Pressable>
    {hosts?.endpointError ? warn(hosts.endpointError) : line && <Text style={t.meta}>{line}</Text>}
    {open && <View style={{ gap: 10, maxWidth: 560 }}>
      {field(tr("compass.endpoint.url"), url, setUrl)}
      {field(tr("compass.endpoint.keyFile"), keyFile, setKeyFile, tr("compass.endpoint.keyFileHint"))}
      {field(tr("compass.endpoint.header"), header, setHeader, tr("compass.endpoint.headerHint"))}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        <Button title={tr("compass.endpoint.save")} kind="secondary" theme={theme} compact={compact} loading={busy} disabled={!url.trim() || !keyFile.trim()}
          onPress={() => onChange({ endpoint: { url: url.trim(), keyFile: keyFile.trim(), header: header.trim() || "Authorization" } })} />
        {set && <Button title={tr("compass.endpoint.stop")} kind="ghost" theme={theme} compact={compact} disabled={busy} onPress={() => onChange({ endpoint: null })} />}
      </View>
    </View>}
  </View>;
}
