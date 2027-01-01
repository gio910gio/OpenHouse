/*
  # ბავშვის ბარათი: დედა და მამა (გიორგი, 01.01.2027)

  თითო მშობელზე პირადი ნომერი და სახელი, გვარი. ჯერჯერობით არცერთი სავალდებულო არ არის.
  ძველი children.parent_name რჩება: მასში არ წერია, დედაა თუ მამა.
*/
ALTER TABLE public.children
  ADD COLUMN mother_pn text, ADD COLUMN mother_name text,
  ADD COLUMN father_pn text, ADD COLUMN father_name text,
  ADD CONSTRAINT children_mother_pn_check CHECK (mother_pn ~ '^[A-Za-z0-9-]{5,20}$'),
  ADD CONSTRAINT children_father_pn_check CHECK (father_pn ~ '^[A-Za-z0-9-]{5,20}$'),
  ADD CONSTRAINT children_parents_differ CHECK (mother_pn <> father_pn AND mother_pn <> personal_number AND father_pn <> personal_number);
CREATE INDEX children_mother_pn_idx ON public.children (mother_pn);
CREATE INDEX children_father_pn_idx ON public.children (father_pn);
