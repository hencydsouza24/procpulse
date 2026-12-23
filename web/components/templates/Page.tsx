import type {ReactNode} from 'react';
import {Layout, LayoutContent} from '@astryxdesign/core/Layout';
import {VStack} from '@astryxdesign/core/Stack';
import {Heading, Text} from '@astryxdesign/core/Text';
import {Banner} from '@astryxdesign/core/Banner';
import {usePageMotion} from '@/hooks/usePageMotion.ts';

export default function Page({title, intro, error, children}: {title: string; intro?: string; error?: string; children: ReactNode}) {
  return (
    <Layout
      height="fill"
      content={
        <LayoutContent role="main" padding={4} className={usePageMotion()}>
          <VStack gap={5}>
            <VStack gap={1}>
              <Heading level={1}>{title}</Heading>
              {intro && <Text color="secondary">{intro}</Text>}
            </VStack>
            {error && <Banner status="error" title={error} />}
            {children}
          </VStack>
        </LayoutContent>
      }
    />
  );
}
