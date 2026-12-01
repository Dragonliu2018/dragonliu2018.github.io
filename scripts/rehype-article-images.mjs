/** Add lazy loading and semantic figures while keeping image URLs on this site. */
export function rehypeArticleImages() {
  return (tree) => {
    const walk = (node) => {
      if (node && node.type === 'element' && node.tagName === 'img') {
        node.properties ??= {};
        // Native lazy loading avoids eagerly downloading dozens of below-fold
        // article figures. Explicit author choices still win.
        node.properties.loading ??= 'lazy';
        node.properties.decoding ??= 'async';


      }
      if (node && node.children) {
        node.children.forEach(walk);

        // Build standalone image paragraphs as semantic figures. Doing this
        // here avoids client-side DOM replacement and the associated layout shift.
        if (
          node.type === 'element' &&
          node.tagName === 'p' &&
          node.children.length === 1 &&
          node.children[0]?.type === 'element' &&
          node.children[0].tagName === 'img'
        ) {
          const image = node.children[0];
          const alt = typeof image.properties?.alt === 'string' ? image.properties.alt.trim() : '';
          node.tagName = 'figure';
          node.properties = { ...(node.properties ?? {}), className: ['image-figure'] };
          node.children = alt
            ? [image, { type: 'element', tagName: 'figcaption', properties: {}, children: [{ type: 'text', value: alt }] }]
            : [image];
        }
      }
    };
    walk(tree);
  };
}
