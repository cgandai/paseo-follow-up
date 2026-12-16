import { useEffect, useRef, useState, type ReactNode } from "react";
import { Platform, View } from "react-native";
import type { PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { Icon, SidebarRow } from "@getpaseo/plugin/client/ui";
import { useText } from "./i18n";
import { Pressable, Text } from "./text";
import { FOLLOW_UP_ICON } from "./follow-up-icon";
import { useFeatureOn } from "./features";
import { useNewOpen } from "./new";
import { PRS_SCREEN, usePrsEntryShown, usePrsShown, usePrsSummary } from "./prs-entry";
import { MODE } from "../shared/catch-up";
import { NEW_NAME } from "../shared/new-name";
import { ONE_ROW_NAME_MS, ROW_ICONS, oneRowButtons, oneRowLit, sidebarBadges, type OneRowButton, type SidebarBadge } from "../shared/sidebar-rows";

/**
 * One sidebar row instead of four (`one-sidebar-row`, Display `enable_one_sidebar_row`): Follow-up's own row, opening
 * Home, with a button for each other row that is on (Dispatch, Catch up, Pull requests) and Settings in its trailing
 * slot, which presses on its own. Each button keeps its row's icon and count (`sidebarBadges`, the same function the
 * rows draw with), the open screen's button is lit (`oneRowLit`), and each has its name as its accessible label, its
 * desktop hover title, and on a long-press in place of the row's name for a moment (a phone has no hover). On a phone
 * each button is a 44 pt target.
 */
type Theme = PluginSidebarItemProps["theme"];
export type OneRowLinks = {
  openSettings?: () => void;
  openDispatch?: (openScreen: PluginSidebarItemProps["openScreen"]) => void;
  openCatchUp?: () => void;
  openPrs?: (openScreen: PluginSidebarItemProps["openScreen"]) => void;
};

/** A count on a button's corner: the rows' pill, smaller, so the row's width never changes with it. */
function CornerCount({ theme, badge, label }: { theme: Theme; badge: SidebarBadge; label: string }) {
  const c = theme.colors;
  const warn = badge.tone === "warning";
  return <View accessibilityLabel={label} pointerEvents="none" style={{ position: "absolute", top: -3, right: -5, minWidth: 15, height: 15, paddingHorizontal: 3, borderRadius: 8, alignItems: "center", justifyContent: "center",
    backgroundColor: warn ? c.statusWarning : c.surface2, borderWidth: 1.5, borderColor: c.surface0 }}>
    <Text style={{ color: warn ? c.surface0 : c.foreground, fontSize: 9, lineHeight: 11, fontWeight: "700", fontVariant: ["tabular-nums"] }}>{badge.count > 99 ? "99+" : String(badge.count)}</Text>
  </View>;
}

function RowButton({ theme, compact, icon, name, lit, badge, badgeLabel, onPress, onName, testID }: {
  theme: Theme; compact: boolean; icon: string; name: string; lit: boolean; badge: SidebarBadge | null; badgeLabel: string; onPress: () => void; onName: (name: string) => void; testID: string;
}) {
  const c = theme.colors;
  const size = compact ? 44 : 26;
  // The desktop hover title: React Native Web drops `title` on a Pressable, so it goes on a wrapper's DOM node (kit's IconButton).
  const tip = useRef<View | null>(null);
  useEffect(() => { if (Platform.OS === "web") (tip.current as unknown as { setAttribute?: (k: string, v: string) => void } | null)?.setAttribute?.("title", name); }, [name]);
  const label = badge ? `${name}, ${badgeLabel}` : name;
  return <View ref={tip}>
    <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: lit }} onPress={onPress}
      onLongPress={() => onName(name)} delayLongPress={400} hitSlop={compact ? 0 : 3}
      style={state => ({ width: size, height: size, borderRadius: 6, alignItems: "center", justifyContent: "center",
        backgroundColor: lit ? c.surface2 : (state as { hovered?: boolean; pressed?: boolean }).pressed || (state as { hovered?: boolean }).hovered ? c.surface1 : "transparent" })}>
      <View>
        <Icon name={icon} size={compact ? 18 : 14} color={lit ? c.foreground : c.foregroundMuted} />
        {badge && <CornerCount theme={theme} badge={badge} label={badgeLabel} />}
      </View>
    </Pressable>
  </View>;
}

/** Follow-up's row as the one row. `needs` and `inSidebarView` are what Follow-up's row already reads (invariant 333). */
export function OneSidebarRow({ theme, compact, currentScreen, openScreen, screenId, display, needs, inSidebarView, links, extra }: {
  theme: Theme; compact: boolean; currentScreen: PluginSidebarItemProps["currentScreen"]; openScreen: PluginSidebarItemProps["openScreen"]; screenId: string;
  display: Record<string, unknown> | null; needs: number; inSidebarView: boolean; links: OneRowLinks; extra?: ReactNode;
}) {
  const tr = useText();
  const dispatchOn = useFeatureOn("dispatch");
  const prsOn = usePrsEntryShown(useFeatureOn("prs"));
  const prs = usePrsSummary();
  const prsShown = usePrsShown();
  const newOpen = useNewOpen();
  const [named, setNamed] = useState<string | null>(null);
  useEffect(() => { if (!named) return; const t = setTimeout(() => setNamed(null), ONE_ROW_NAME_MS); return () => clearTimeout(t); }, [named]);
  // Each button follows its row's gate: the row's switch and its feature (Pull requests: while its page is offered).
  const buttons = oneRowButtons({ values: display, dispatch: dispatchOn && !!links.openDispatch, prs: prsOn && !!links.openPrs });
  const badges = sidebarBadges({ needs, review: prs.review, reviewOverDay: prs.overDay, inSidebarView, catchUp: buttons.includes("catchUp") });
  const lit = oneRowLit({ screen: currentScreen, newOpen, prsShown, buttons }, { home: screenId, prs: PRS_SCREEN });
  const spec: Record<OneRowButton, { icon: string; name: string; badge: SidebarBadge | null; badgeLabel: string; press: () => void }> = {
    dispatch: { icon: ROW_ICONS.dispatch, name: NEW_NAME, badge: null, badgeLabel: "", press: () => links.openDispatch?.(openScreen) },
    catchUp: { icon: ROW_ICONS.catchUp, name: MODE.name, badge: badges.catchUp, badgeLabel: tr("app.sidebarRows.toCatchUpOn", { count: needs }), press: () => links.openCatchUp?.() },
    prs: { icon: ROW_ICONS.prs, name: prs.name, badge: badges.prs, badgeLabel: tr("app.sidebarRows.needYourReview", { count: prs.review }), press: () => links.openPrs?.(openScreen) },
    settings: { icon: "Settings", name: tr("app.sidebarRows.followUpSettings"), badge: null, badgeLabel: "", press: () => links.openSettings?.() },
  };
  const homeCount = badges.home;
  return <SidebarRow icon={FOLLOW_UP_ICON} label={named ?? undefined} active={lit === "home"} onPress={() => openScreen({ screenId, params: { section: "needs" } })}
    trailing={<View testID="follow-up-one-row" style={{ flexDirection: "row", alignItems: "center", gap: compact ? 0 : 2 }}>
      {extra}
      {homeCount && <View style={{ marginRight: compact ? 2 : 4, minWidth: 18, height: 18, paddingHorizontal: 5, borderRadius: 9, alignItems: "center", justifyContent: "center", backgroundColor: theme.colors.statusWarning }} accessibilityLabel={tr("app.live.sidebarNeed", { count: homeCount.count })}>
        <Text style={{ color: theme.colors.surface0, fontSize: 11, lineHeight: 14, fontWeight: "700", fontVariant: ["tabular-nums"] }}>{homeCount.count}</Text>
      </View>}
      {buttons.map(b => <RowButton key={b} testID={`follow-up-one-row-${b}`} theme={theme} compact={compact} icon={spec[b].icon} name={spec[b].name} lit={lit === b} badge={spec[b].badge} badgeLabel={spec[b].badgeLabel} onPress={spec[b].press} onName={setNamed} />)}
    </View>} />;
}
