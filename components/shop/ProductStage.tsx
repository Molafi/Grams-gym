import { PackArt } from "./PackArt";

/** Product page picture: the pack drawing (no 3D, so the page stays light on phones). */
export function ProductStage({
  pack,
  name,
}: {
  pack: { shape: "tub" | "shaker" | "box"; labelColor: string; accentColor: string; brand: string };
  name: string;
}) {
  return (
    <div className="card relative overflow-hidden" data-testid="product-stage">
      <div role="img" aria-label={name} className="relative aspect-square bg-[radial-gradient(70%_60%_at_50%_35%,#1c2029,#07080a)]">
        <PackArt shape={pack.shape} labelColor={pack.labelColor} accentColor={pack.accentColor} brand={pack.brand} className="absolute inset-0 m-auto h-[70%] w-[70%] text-ink" />
      </div>
    </div>
  );
}
