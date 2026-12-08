import type { ComponentProps } from 'react';
import {
  Breadcrumb,
  PageHeader,
  PageHeaderBreadcrumbBar,
  PageHeaderContent,
  PageHeaderContentText,
  PageHeaderHeroImage,
  PageHeaderTabBar,
} from '@carbon/react';

type ContentProps = ComponentProps<typeof PageHeaderContent>;

export function Header(props: ContentProps) {
  return (
    <PageHeader className="header">
      <PageHeaderBreadcrumbBar>
        <Breadcrumb />
      </PageHeaderBreadcrumbBar>
      <PageHeaderContent {...props}>
        <PageHeaderContentText subtitle="Subtitle" />
      </PageHeaderContent>
      <PageHeaderHeroImage />
      <PageHeaderTabBar />
      <PageHeaderTabBar />
    </PageHeader>
  );
}
