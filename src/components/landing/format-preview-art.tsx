import Image from "next/image";
import type { Placement } from "@/types/domain";

const photos: Partial<Record<Placement, { src: string; alt: string }>> = {
  bike_rear: {
    src: "/images/blinkmyad/ad-formats/bike-bag-portrait.webp",
    alt: "Illustration of a portrait digital ad screen on a rider’s wearable backpack",
  },
  car_interior: {
    src: "/images/blinkmyad/ad-formats/car-interior.webp",
    alt: "Illustration of a seat-back ad screen seen by a passenger inside a car",
  },
};

export function FormatPreviewArt({ type }: { type: Placement }) {
  const photo = photos[type];
  if (photo) {
    return (
      <div className="relative h-full w-full overflow-hidden bg-surface-sunken">
        <Image
          src={photo.src}
          alt={photo.alt}
          fill
          sizes="(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw"
          className="object-cover"
        />
        <span className="absolute right-2 bottom-2 rounded bg-ink/80 px-2 py-0.5 text-xs text-white">
          Illustration
        </span>
      </div>
    );
  }
  return <span className="text-sm text-muted-foreground">Archived placement</span>;
}
