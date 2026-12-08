import type { ComponentProps } from 'react';
import {
  Breadcrumb,
  preview__PageHeader as PageHeader,
  PageHeaderTabBar,
} from '@carbon/react';

type ContentProps = ComponentProps<typeof PageHeader.Content>;

export function Header(props: ContentProps) {
  return (
    <PageHeader.Root className="header">
      <PageHeader.BreadcrumbBar>
        <Breadcrumb />
      </PageHeader.BreadcrumbBar>
      <PageHeader.Content {...props}>
        <PageHeader.ContentText subtitle="Subtitle" />
      </PageHeader.Content>
      <PageHeader.HeroImage />
      <PageHeader.PageHeaderTabBar />
      <PageHeaderTabBar />
    </PageHeader.Root>
  );
}
