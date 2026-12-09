import { Tearsheet } from '@carbon/ibm-products';

export function Shown({ open }: { open: boolean }) {
  return (
    <Tearsheet open={open} title="Shown" actions={[{ label: 'Save' }]}>body
          </Tearsheet>
  );
}

export function Hidden({ open }: { open: boolean }) {
  return (
    <Tearsheet open={open} title="Hidden" hideCloseButton>body
          </Tearsheet>
  );
}

export function Transactional({ open }: { open: boolean }) {
  return (
    <Tearsheet
      open={open}
      title="Transactional"
      actions={[{ label: 'Save' }]}
      hideCloseButton>body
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
      <Tearsheet open={open} title="List" actions={list} hideCloseButton={!!list?.length}>
        body
      </Tearsheet>
      <Tearsheet
        open={open}
        title="Both"
        actions={list}
        hideCloseButton={!(close ?? !list?.length)}>
        body
      </Tearsheet>
    </>
  );
}
