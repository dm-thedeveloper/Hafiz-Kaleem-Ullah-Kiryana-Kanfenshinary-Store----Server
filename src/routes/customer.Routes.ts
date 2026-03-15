import { Router } from "express";
import {
  createCustomer,
  updateCustomer,
  deleteCustomer,
  getCustomer,
  getAllCustomers,
} from "../controller/customer.controller";

const router = Router();

router.route("/customer").post(createCustomer);
router.route("/customer").get(getAllCustomers);

router.route("/customer/:id").get(getCustomer);
router.route("/customer/:id").put(updateCustomer);
router.route("/customer/:id").delete(deleteCustomer);
export default router;
