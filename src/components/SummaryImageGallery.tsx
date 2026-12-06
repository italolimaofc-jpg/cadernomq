import { createContext, useContext, useState, type ReactNode } from "react";
import { ImageViewer, type GalleryRequest } from "./ImageViewer";

const OpenSummaryImage = createContext<((request: GalleryRequest) => void) | null>(null);
export const useOpenSummaryImage = () => useContext(OpenSummaryImage);

export function SummaryImageGallery({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<GalleryRequest | null>(null);
  return (
    <OpenSummaryImage.Provider value={setRequest}>
      {children}
      <ImageViewer request={request} title="Imagens do resumo" onClose={() => setRequest(null)} />
    </OpenSummaryImage.Provider>
  );
}
