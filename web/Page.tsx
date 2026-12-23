import type {ReactNode} from 'react';
import {Layout, LayoutContent} from '@astryxdesign/core/Layout';
import {VStack} from '@astryxdesign/core/Stack';
import {Heading} from '@astryxdesign/core/Text';
import {Banner} from '@astryxdesign/core/Banner';

export default function Page({title, error, children}: {title: string; error?: string; children: ReactNode}) {
  return (
    <Layout
      height="fill"
      content={
        <LayoutContent role="main" padding={4}>
          <VStack gap={4}>
            <Heading level={1}>{title}</Heading>
            {error && <Banner status="error" title={error} />}
            {children}
          </VStack>
        </LayoutContent>
      }
    />
  );
}
