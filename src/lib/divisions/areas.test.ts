import { expect, it } from 'vitest';
import { splitAreas } from './areas';

it('splits on ; and , but not inside brackets', () => {
  expect(splitAreas('Polymer Composites; Natural Fiber (Bamboo; Sisal);  Tribology, Coatings;')).toEqual(
    ['Polymer Composites', 'Natural Fiber (Bamboo; Sisal)', 'Tribology', 'Coatings']);
  expect(splitAreas(null)).toEqual([]);
});
