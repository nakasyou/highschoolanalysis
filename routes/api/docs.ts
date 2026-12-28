import { defineHandler } from "void";

const REDOC_HTML = `<!doctype html>
<html lang="ja">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>API Reference | High School Analysis</title>
    <style>
      body {
        margin: 0;
        padding: 0;
        background: #ffffff;
      }
    </style>
  </head>
  <body>
    <redoc spec-url="/api/openapi.json"></redoc>
    <script
      type="module"
      src="https://cdn.redoc.ly/redoc/latest/bundles/redoc.standalone.js"
    ></script>
  </body>
</html>`;

export const GET = defineHandler((c) => {
  return c.html(REDOC_HTML);
});
