import assert from "node:assert/strict";
import test from "node:test";
import { visibleSellerCards } from "../src/features/ventas/domain/seller-carousel.ts";
test("fills available width with at most four sellers",()=>{
  assert.equal(visibleSellerCards(1350,1),1);
  assert.equal(visibleSellerCards(1350,2),2);
  assert.equal(visibleSellerCards(1350,3),3);
  assert.equal(visibleSellerCards(1350,4),4);
  assert.equal(visibleSellerCards(1350,7),4);
});
test("fits full cards on mobile and narrower containers",()=>{
  assert.equal(visibleSellerCards(320,4),1);
  assert.equal(visibleSellerCards(532,4),2);
  assert.equal(visibleSellerCards(804,4),3);
  assert.equal(visibleSellerCards(1076,4),4);
  assert.equal(visibleSellerCards(0,0),1);
});
