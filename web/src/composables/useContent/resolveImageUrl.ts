export type ImageUrlSource = {
  imageUrl?: string;
};

export function resolveImageUrl(source?: ImageUrlSource): string {
  return source?.imageUrl?.trim() || '';
}

export function resolveImageUrlFromSources(
  ...sources: (ImageUrlSource | undefined)[]
): string {
  for (const source of sources) {
    const imageUrl = resolveImageUrl(source);

    if (imageUrl) {
      return imageUrl;
    }
  }

  return '';
}
