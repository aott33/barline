import { HeartIcon } from "../icons";
import { safeStorage, setFavourite } from "../settings";

/**
 * The heart toggle used on library cards and the chart screen. Pressed means
 * the chart is a favourite. It writes straight to the favourites store; the
 * screens hear about the change through subscribeSettings, the same way they
 * hear about a change from the account, so one path serves both.
 */
export function FavouriteButton({ chartId, favourite, className, label, tabIndex }: { chartId: string; favourite: boolean; className: string; label?: boolean; tabIndex?: number }) {
  const name = favourite ? "Remove favourite" : "Favourite";
  return (
    <button type="button" className={className} aria-pressed={favourite} aria-label={name} title={name} tabIndex={tabIndex}
      onClick={() => setFavourite(safeStorage(), chartId, !favourite)}>
      <HeartIcon filled={favourite} />
      {label && <span>Favourite</span>}
    </button>
  );
}
