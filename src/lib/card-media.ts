export type CardMedia = {
  image?: string | null | undefined;
  image_side?: string | undefined;
  front_images?: string[] | null;
  back_images?: string[] | null;
};

export function pictures(card: CardMedia, side: "front" | "back") {
  const list = card[`${side}_images`];
  if (list?.length) return list;
  return card.image && (card.image_side ?? "back") === side ? [card.image] : [];
}

export function mediaFields(card: CardMedia) {
  return { front_images: card.front_images ?? [], back_images: card.back_images ?? [] };
}
