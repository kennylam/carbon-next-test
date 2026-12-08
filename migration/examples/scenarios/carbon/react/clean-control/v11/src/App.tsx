import {
  Accordion,
  AccordionItem,
  Column,
  Grid,
  Heading,
  Link,
  Section,
} from '@carbon/react';

/** Uses only components v12 doesn't change. The skill must report nothing. */
export default function App() {
  return (
    <Grid>
      <Column sm={4} md={8} lg={16}>
        <Section>
          <Heading>Help center</Heading>
          <Accordion>
            <AccordionItem title="How do I reset my password?">
              Use the <Link href="#reset">reset page</Link>.
            </AccordionItem>
            <AccordionItem title="Where are invoices?">
              Under <Link href="#billing">Billing</Link>.
            </AccordionItem>
          </Accordion>
        </Section>
      </Column>
    </Grid>
  );
}
