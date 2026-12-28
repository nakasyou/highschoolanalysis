declare module "@svg-maps/japan" {
  export interface SvgMapLocation {
    id: string;
    name: string;
    path: string;
  }

  export interface SvgMap {
    label: string;
    viewBox: string;
    locations: Array<SvgMapLocation>;
  }

  const japanMap: SvgMap;
  export default japanMap;
}
