import { Tearsheet } from '@carbon/ibm-products';

export function Shown({ open }: { open: boolean }) {
  return (
    <Tearsheet open={open} title="Shown" hasCloseIcon actions={[{ label: 'Save' }]}>
      body
    </Tearsheet>
  );
}

export function Hidden({ open }: { open: boolean }) {
  return (
    <Tearsheet open={open} title="Hidden" hasCloseIcon={false}>
      body
    </Tearsheet>
  );
}

export function Transactional({ open }: { open: boolean }) {
  return (
    <Tearsheet open={open} title="Transactional" actions={[{ label: 'Save' }]}>
      body
    </Tearsheet>
  );
}

export function Passive({ open }: { open: boolean }) {
  return (
    <Tearsheet open={open} title="Passive">
      body
    </Tearsheet>
  );
}

export function Dynamic({ open, list, close }: { open: boolean; list: object[]; close?: boolean }) {
  return (
    <>
      <Tearsheet open={open} title="List" actions={list}>
        body
      </Tearsheet>
      <Tearsheet open={open} title="Both" hasCloseIcon={close} actions={list}>
        body
      </Tearsheet>
    </>
  );
}
