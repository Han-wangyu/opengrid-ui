// ADR 0056/0057 hard stop: license and watermark machinery must never enter
// the facade. The v37 public census contains no such members (the machinery
// lives behind ModuleRegistry/LicenseManager and the internal IWatermark
// interface), so this is a preventive denylist of exact mechanism names
// rather than a substring scan: a business field such as `licenseNumber`
// must still pass through.
const EXCLUDED_KEYS = new Set([
  // LicenseManager / module-registration surface (community + enterprise).
  'licensekey',
  'licensemanager',
  'gridlicensemanager',
  'licensedetails',
  'licenseinfo',
  'setlicensekey',
  'validatelicense',
  'setchartslicensemanager',
  'getlicensedetails',
  'getlicenseinfo',
  // IWatermark surface (including enterprise GridLicenseManager members).
  'watermark',
  'watermarkmessage',
  'watermarkselector',
  'isdisplaywatermark',
  'setwatermarkmessage',
  'getwatermarkmessage',
  'getwatermarkselector',
]);

export function isExcludedKey(name: string): boolean {
  return EXCLUDED_KEYS.has(name.toLowerCase());
}
