export type Banner = {
  id: number;
  tone: "success" | "error" | "info";
  message: string;
  actionLabel?: string;
  onAction?: () => void | Promise<void>;
  secondaryActionLabel?: string;
  onSecondaryAction?: () => void | Promise<void>;
  persistOnNavigation?: boolean;
  autoDismissMs?: number;
};

export type BannerOptions = Omit<Banner, "id" | "tone" | "message">;

export type ShowBanner = (
  tone: Banner["tone"],
  message: string,
  options?: BannerOptions,
) => void;

export function bannerClasses(tone: Banner["tone"]): string {
  switch (tone) {
    case "success":
      return "border border-[#CDE3D4] bg-[#F1F8F3] text-[#24553A]";
    case "error":
      return "border border-[#F1C7B5] bg-[#FFF1EB] text-[#A24628]";
    case "info":
    default:
      return "border border-[#D6E4EA] bg-[#F1F7F9] text-[#315566]";
  }
}
