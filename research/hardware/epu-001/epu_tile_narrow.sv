// V6 width candidate; 18-bit signed accumulator, 32-bit sign-extended output. HDL unverified.
// Fixed 4x4 INT8 systolic tile. Row-major packed A, B, and C.
// start accepted only while idle; reset aborts; done pulses for one cycle.
// Inputs latched at acceptance; C retained until next completion.
module epu_tile_narrow(input logic clk, rst, start,
  input logic [127:0] a, b,
  output logic busy, done,
  output logic [511:0] c);
  logic [127:0] ar, br;
  logic [3:0] step;
  logic signed [7:0] x [0:3][0:3], y [0:3][0:3];
  logic signed [17:0] acc [0:3][0:3];
  wire signed [7:0] nx [0:3][0:3], ny [0:3][0:3];
  wire signed [15:0] p [0:3][0:3];
  wire signed [17:0] sum [0:3][0:3];
  genvar i,j;
  generate for (i=0;i<4;i=i+1) begin: rows
    for(j=0;j<4;j=j+1) begin: cols
      if(j==0) assign nx[i][j] = (step>=i && step<i+4) ? $signed(ar[8*(4*i+step-i)+:8]) : 8'sd0;
      else assign nx[i][j]=x[i][j-1];
      if(i==0) assign ny[i][j] = (step>=j && step<j+4) ? $signed(br[8*(4*(step-j)+j)+:8]) : 8'sd0;
      else assign ny[i][j]=y[i-1][j];
      assign p[i][j]=nx[i][j]*ny[i][j];
      assign sum[i][j]=acc[i][j]+{{2{p[i][j][15]}},p[i][j]};
      always_ff @(posedge clk) begin
        if(rst) begin x[i][j]<=0; y[i][j]<=0; acc[i][j]<=0; c[32*(4*i+j)+:32]<=0; end
        else if(start && !busy) begin x[i][j]<=0; y[i][j]<=0; acc[i][j]<=0; end
        else if(busy) begin
          x[i][j]<=nx[i][j]; y[i][j]<=ny[i][j]; acc[i][j]<=sum[i][j];
          if(step==9) c[32*(4*i+j)+:32]<={{14{sum[i][j][17]}},sum[i][j]};
        end
      end
    end
  end endgenerate
  always_ff @(posedge clk) begin
    if(rst) begin ar<=0; br<=0; step<=0; busy<=0; done<=0; end
    else begin
      done<=0;
      if(start && !busy) begin ar<=a; br<=b; step<=0; busy<=1; end
      else if(busy) begin
        if(step==9) begin busy<=0; done<=1; end
        else step<=step+1;
      end
    end
  end
endmodule
