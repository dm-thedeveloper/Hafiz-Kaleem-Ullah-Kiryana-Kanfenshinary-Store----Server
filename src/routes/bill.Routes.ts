import { Router } from "express";
import {
  createBill,
  deleteBill,
  getBillById,
  getAllBills,
} from "../controller/bill.Controller";

const router = Router();

router.route("/bill").post(createBill);
router.route("/bill/:id").delete(deleteBill);
router.route("/bill/:id").get(getBillById);
router.route("/bill").get(getAllBills);

export default router;
