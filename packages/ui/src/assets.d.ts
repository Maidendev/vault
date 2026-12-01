// Images are imported as URLs; the app's bundler (Vite) resolves them.
declare module "*.png" {
  const url: string;
  export default url;
}
