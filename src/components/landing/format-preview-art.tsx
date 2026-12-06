import Image from "next/image";
import type { Placement } from "@/types/domain";

const photos: Partial<Record<Placement, { src: string; alt: string }>> = {
  auto_rear: {
    src: "/images/blinkmyad/ad-formats/auto-rear.webp",
    alt: "Illustration of a digital ad screen on the back of an auto rickshaw in city traffic",
  },
  bike_rear: {
    src: "/images/blinkmyad/ad-formats/bike-rear.webp",
    alt: "Illustration of a digital ad screen on a motorcycle luggage rack",
  },
  auto_side: {
    src: "/images/blinkmyad/ad-formats/auto-side.webp",
    alt: "Illustration of a digital ad screen on the side of an auto rickshaw",
  },
  car_rear: {
    src: "/images/blinkmyad/ad-formats/car-rear.webp",
    alt: "Illustration of a digital ad screen in the rear window of a car",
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
