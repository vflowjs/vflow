import { NgDocPage } from '@ng-doc/core';
import PackagesCategory from '../ng-doc.category';
import { DragDropDemoComponent } from './demo/drag-drop-demo.component';

const Page: NgDocPage = {
  title: `Drag and drop`,
  mdFile: './index.md',
  category: PackagesCategory,
  order: 5,
  demos: { DragDropDemoComponent },
};

export default Page;
