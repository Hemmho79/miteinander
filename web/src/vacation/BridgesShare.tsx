// The bridge day card (M18c, F-94): free for everyone, because it holds no personal data. The
// person decides whether region and year go on it by sharing it at all; no names, no quota.
import { useTranslation } from "react-i18next";
import { ImageShare } from "../share/ImageShare";
import { drawBridgesCard } from "../share/cards";
import type { Bridge } from "./calc";
import { useFmt } from "./format";

export function BridgesShare(props: { list: Bridge[]; title: string; fileName: string }) {
  const { t } = useTranslation();
  const f = useFmt();
  if (props.list.length === 0) return null;
  const items = props.list.map((b) => ({ main: t("cards.bridgeMain", { count: b.cost, leave: f.num(b.cost), free: b.free }), sub: f.range(b.from, b.to) }));
  return (
    <ImageShare
      label={t("cards.bridgesShare")}
      fileName={props.fileName}
      alt={t("cards.bridgesAlt", { title: props.title, count: props.list.length })}
      version={`${props.title}|${props.list.length}|${props.list[0]?.from}`}
      draw={() =>
        drawBridgesCard({
          byline: t("cards.bridgesByline"),
          title: props.title,
          items,
          more: (count) => t("cards.more", { count }),
          note: t("cards.bridgesNote"),
          appName: t("app.name"),
        })
      }
    />
  );
}
