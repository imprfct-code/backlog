const shapes = {
  landscape: 'M0 1h16v14H0zM2 3v10h12V3zM4 4h2v2H4zM3 11h1V9h2v1h2V8h2V6h2v2h1v4H3z',
  star: 'M7 0h2v4h2v2h2v1h3v2h-3v1h-2v2H9v4H7v-4H5v-2H3V9H0V7h3V6h2V4h2z',
  cursor: 'M4 2h2v2h3v2h3v4H9v2H6v2H4z',
  down: 'M1 4h14v3h-2v2h-2v2H9v2H7v-2H5V9H3V7H1z',
  check: 'M1 7h3v2h2v2h1V9h2V7h2V5h2V3h2v4h-2v2h-2v2H9v2H7v2H5v-2H3v-2H1z',
  pad: 'M2 3h4v1h4V3h4v2h1v3h1v5h-4v-1h-1v-2H5v2H4v1H0V8h1V5h1zM3 5v1H2v2h1v1h2V8h1V6H5V5zm7 2v2h2V7zm2-2v2h2V5z',
  compass: 'M5 0h6v1h2v2h2v2h1v6h-1v2h-2v2h-2v1H5v-1H3v-2H1v-2H0V5h1V3h2V1h2zM5 2v1H3v2H2v6h1v2h2v1h6v-1h2v-2h1V5h-1V3h-2V2zm5 2h2v2h-1v2h-1v2H8v1H6v1H4v-2h1V8h1V6h2V5h2zM7 7v2h2V7z',
  library: 'M0 2h4v12H0zM1 4v2h2V4zm4-3h4v13H5zm1 9v2h2v-2zm4-7h3v3h1v3h1v3h1v2h-3v-2h-1V9h-1V6h-1z',
  plus: 'M7 1h2v6h6v2H9v6H7V9H1V7h6z',
  bookmark: 'M2 1h12v14h-2v-1h-2v-2H6v2H4v1H2zm2 2v9h1v-1h1v-1h4v1h1v1h1V3z',
  tiers: 'M1 1h3v3H1zm5 0h9v3H6zM1 6h3v3H1zm5 0h7v3H6zM1 11h3v3H1zm5 0h5v3H6z',
  chart: 'M1 8h3v6H1zm5-6h3v12H6zm5 3h3v9h-3z',
  user: 'M6 1h4v1h1v5h-1v1H6V7H5V2h1zM4 9h8v1h2v2h1v3H1v-3h1v-2h2z',
  cross: 'M2 2h2v2h2v2h4V4h2V2h2v2h-1v2h-2v1h-1v2h1v1h2v2h1v2h-2v-1h-2v-2H9v-1H7v1H6v2H4v1H2v-2h1v-2h2V9h1V7H5V6H3V4H2z',
  heart: 'M2 2h4v1h1v1h2V3h1V2h4v1h1v1h1v4h-1v1h-1v1h-1v1h-1v1h-2v2H9v1H7v-1H6v-2H4v-1H3v-1H2V9H1V8H0V4h1V3h1z',
  heartOutline: 'M2 2h4v1h1v1h2V3h1V2h4v1h1v1h1v4h-1v1h-1v1h-1v1h-1v1h-2v2H9v1H7v-1H6v-2H4v-1H3v-1H2V9H1V8H0V4h1V3h1zM2 4v3h1v1h1v1h1v1h2v2h2v-2h2V9h1V8h1V7h1V4h-3v1h-1v1H6V5H5V4z',
  pencil: 'M11 1h2v1h1v1h1v2h-1v1h-1v1L9 3zm-3 3 4 4-7 7H1v-4zM2 12v2h2z',
}

export function PixelIcon({name, size = 16, className}: {name: keyof typeof shapes, size?: number, className?: string}) {
  return <svg className={className ? 'pixel-icon ' + className : 'pixel-icon'} width={size} height={size} viewBox="0 0 16 16"
    shapeRendering="crispEdges" fill="currentColor" fillRule="evenodd" aria-hidden="true">
    <path d={shapes[name]}/>
  </svg>
}
