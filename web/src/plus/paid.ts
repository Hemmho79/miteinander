// Sharing and exports (M11, Entscheidung des Auftraggebers): only with paid Plus, not in the trial
// and not in the solo mode. The data export of "Sicherheit und Daten" (F-44) stays free.
import { useCouple } from "../couple/CoupleContext";

export function usePaid(): boolean {
  const { active, plus } = useCouple();
  return active && (plus?.via === "license" || plus?.via === "grace");
}
