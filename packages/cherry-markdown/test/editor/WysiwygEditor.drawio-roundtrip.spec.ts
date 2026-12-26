import { Crepe } from '@milkdown/crepe';
import { editorViewCtx } from '@milkdown/kit/core';
import { describe, expect, it } from 'vitest';
import { drawio } from '../../src/wysiwyg/nodes/drawio';

const xml = encodeURI('<mxfile><diagram name="测试">图🙂</diagram></mxfile>');
const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB';
const syntax = `![draw.io](${image}){data-type=drawio data-xml=${xml}}`;

async function withFreshEditor(markdown: string, inspect: (crepe: Crepe) => void) {
  const root = document.createElement('div');
  document.body.append(root);
  const crepe = new Crepe({
    root,
    defaultValue: markdown,
    features: Object.fromEntries(Object.values(Crepe.Feature).map((feature) => [feature, false])),
  });
  crepe.editor.use(drawio);
  try {
    await crepe.create();
    inspect(crepe);
    return crepe.getMarkdown();
  } finally {
    await crepe.destroy();
    root.remove();
  }
}

function readDrawioNodes(crepe: Crepe) {
  return crepe.editor.action((ctx) => {
    const nodes = [];
    ctx.get(editorViewCtx).state.doc.descendants((node, position, parent) => {
      if (node.type.name === 'cherry_drawio') nodes.push({ node, position, parent: parent?.type.name });
    });
    return nodes;
  });
}

function assertDrawioRoundtrip(crepe: Crepe, expectedXml: string[]) {
  const nodes = readDrawioNodes(crepe);
  expect(nodes.map(({ node }) => node.attrs)).toEqual(
    expectedXml.map((xmlData) => ({ desc: 'draw.io', base64: image, xmlData })),
  );
  return nodes;
}

describe('WYSIWYG Drawio Markdown roundtrip', () => {
  it('restores editable diagrams in headings and nested inline marks after saving and reopening', async () => {
    const initial = [
      `# 标题 ${syntax} 后文`,
      `# 标题 **强调 ${syntax} 尾**`,
      `*斜体 ${syntax} 尾*`,
      `[链接 ${syntax} 尾](https://example.test/link)`,
      `普通段落 ${syntax}`,
    ].join('\n\n');
    const updatedXml = encodeURI('<mxfile><diagram name="更新">图🙂</diagram></mxfile>');
    const saved = await withFreshEditor(initial, (crepe) => {
      const nodes = assertDrawioRoundtrip(crepe, Array(5).fill(xml));
      expect(nodes.map(({ parent }) => parent)).toEqual(['heading', 'heading', 'paragraph', 'paragraph', 'paragraph']);
      crepe.editor.action((ctx) => {
        const view = ctx.get(editorViewCtx);
        view.dispatch(
          view.state.tr.setNodeMarkup(nodes[0].position, undefined, {
            ...nodes[0].node.attrs,
            xmlData: updatedXml,
          }),
        );
      });
    });
    expect(saved.match(/data-type=drawio/g)).toHaveLength(5);
    await withFreshEditor(saved, (crepe) => {
      assertDrawioRoundtrip(crepe, [updatedXml, xml, xml, xml, xml]);
      expect(crepe.getMarkdown()).toContain(updatedXml);
    });
  });

  it('keeps ordinary images, code and malformed attributes out of the Drawio transformation', async () => {
    const initial = [
      '普通图片 ![ordinary](https://example.test/ordinary.png)',
      '![empty](https://example.test/empty.png){data-type=drawio data-xml=}',
      '![other](https://example.test/other.png){data-type=drawioX data-xml=abc}',
      '![missing](https://example.test/missing.png){data-type=drawio wrong=abc}',
      '```markdown\n' + syntax + '\n```',
      '`' + syntax + '`',
      `# **${syntax}**`,
    ].join('\n\n');
    const saved = await withFreshEditor(initial, (crepe) => {
      assertDrawioRoundtrip(crepe, [xml]);
      crepe.editor.action((ctx) => {
        const ordinaryImages = [];
        ctx.get(editorViewCtx).state.doc.descendants((node) => {
          if (node.type.name === 'image') ordinaryImages.push(node.attrs.alt);
        });
        expect(ordinaryImages).toEqual(['ordinary', 'empty', 'other', 'missing']);
      });
    });
    expect(saved).toContain('```markdown\n' + syntax);
    expect(saved).toContain('`' + syntax + '`');
  });
});
