/** §10.1 viewport matrix. */
export const VIEWPORTS = [
  { name: 'phone-360x640', width: 360, height: 640, mobile: true },
  { name: 'phone-390x844', width: 390, height: 844, mobile: true },
  { name: 'phone-430x932', width: 430, height: 932, mobile: true },
  { name: 'phone-landscape-844x390', width: 844, height: 390, mobile: true },
  { name: 'ipad-portrait-820x1180', width: 820, height: 1180, mobile: true },
  { name: 'ipad-landscape-1180x820', width: 1180, height: 820, mobile: true },
  { name: 'desktop-1280x720', width: 1280, height: 720, mobile: false },
  { name: 'desktop-1920x1080', width: 1920, height: 1080, mobile: false },
] as const;
