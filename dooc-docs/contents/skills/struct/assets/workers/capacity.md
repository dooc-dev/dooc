How large should the worker pool be? The **Workers** field below sets both the dispatcher's pool size and the number of workers Terraform plans. It describes the desired capacity. To see what is running in a real system, check that system separately.

![Planned worker capacity](preview.pool?view=table&fields=name,replicas)

## Change the pool

Open this example's `dooc.yaml` in the editor. Select the row, change **Workers** and save. The schema behind the **pool** heading shows the allowed range. Try zero to see validation, then save a valid value.

From the directory containing `preview.pool`, check the saved record before running either consumer. Run the following in a local copy with dooc, Node.js and Terraform installed.

```sh
dooc check dooc.yaml &&
  node dispatch.mjs &&
  terraform init -backend=false -input=false &&
  terraform plan -input=false
```

Compare the number of worker names in the job assignments with the number of additions in the plan. Change just **Workers** and repeat. This isolated example uses Terraform's built-in `terraform_data` resources. It needs no cloud account and ends at the plan.

## Dispatch jobs

The dispatcher reads the saved record and sends each job to the next worker in turn.

![Round-robin job assignments](dispatch.mjs)

## Plan capacity

Terraform reads the same file relative to the module and plans one resource per worker. Saving a record in dooc never runs Terraform.

![Worker plan](main.tf)
