export interface LivePlan {
  id: string;
  slug: string;
  name: string;
  short_description: string;
  badge: string;
  monthly_price: number;
  is_recommended: number;
  gst_enabled?: number;
  gst_rate?: number;
}

export interface AnnouncementItem {
  id: string;
  title: string;
  message: string;
  type: string;
  placement: string;
  cta_label?: string | null;
  cta_href?: string | null;
}

interface PublicCatalog {
  plans: LivePlan[];
  announcements: AnnouncementItem[];
}

let pending: Promise<PublicCatalog | null> | undefined;

export function loadPublicCatalog() {
  if (!pending) {
    pending = fetch("/api/public/plans")
      .then<PublicCatalog | null>((response) => (response.ok ? response.json() : null))
      .finally(() => {
        pending = undefined;
      });
  }
  return pending;
}
