# Hello PreviewShip

A minimal browser-ready static site for testing PreviewShip without a framework or build step.

## Publish it

Choose either route:

- Open [PreviewShip Try](https://previewship.com/try), zip this folder, and upload it.
- Run `npx previewship deploy ./examples/hello-previewship`. With no API key configured, this creates a public 24-hour preview.

The folder contains `index.html`, so it can be served as-is. Repeated deployments to the same project keep the same project URL.

## Check what a reviewer can open

Open the reported Preview URL in a fresh browser profile while keeping the publishing session open. A private window or [a second browser with a separate profile](https://cloudbrowser.tv/browser-in-browser#browser-profiles) works. For your own static build, check an image or stylesheet and try one interaction on the hosted page. Then send the Preview URL to the reviewer and keep the Claim URL for yourself.
