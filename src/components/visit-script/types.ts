export type VisitStepType = 'text' | 'locate' | 'photo' | 'gallery' | 'qa' | 'done';

/** 单独图方向：portrait 满屏 / fit 等比看全 / landscape 横屏 */
export type VisitPhotoOrient = 'portrait' | 'fit' | 'landscape';

/** 图组滚动方向：h 横向 / v 纵向 */
export type VisitGalleryDir = 'h' | 'v';

/** 图组内单项方向：l 横向宽卡 / p 纵向高卡 */
export type VisitItemOrient = 'l' | 'p';

export interface VisitOption {
  letter: string;
  text: string;
}

export interface VisitGalleryItem {
  img: string;
  cap?: string;
  orient?: VisitItemOrient;
}

export interface VisitStep {
  type: VisitStepType;
  text?: string;
  label?: string;
  img?: string;
  orient?: VisitPhotoOrient;
  dir?: VisitGalleryDir;
  title?: string;
  up?: boolean;
  intro?: string;
  items?: VisitGalleryItem[];
  question?: string;
  options?: VisitOption[];
  answer?: string;
  explain?: string;
}
