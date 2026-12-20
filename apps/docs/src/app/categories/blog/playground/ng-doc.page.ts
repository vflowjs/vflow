import { NgDocPage } from '@ng-doc/core';
import { CurvesDemoComponent } from '../../docs/edges/curves/demo/curves-demo.component';
import BlogCategory from '../ng-doc.category';

const PlaygroundPostPage: NgDocPage = {
  title: 'A self-hosted code playground',
  mdFile: './index.md',
  category: BlogCategory,
  order: 2,
  demos: { CurvesDemoComponent },
};

export default PlaygroundPostPage;
